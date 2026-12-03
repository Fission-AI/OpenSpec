/**
 * Proposed spec updates.
 *
 * A change proposes edits to specs through its delta files. A delta at
 * `specs/<capability>/spec.md` is aimed at the change's own root. A delta at
 * `specs/@<reference>/<capability>/spec.md` is aimed at a spec a referenced
 * root owns, and the change never writes there.
 *
 * Whether a proposed update has been taken is not stored anywhere. It is read
 * off the owning spec each time: a requirement that already says what the
 * delta proposes is accepted. The one thing a change does record is its
 * planning base (`.openspec-base.yaml`): the text of every requirement it
 * modifies, removes or renames, as that requirement read when the delta was
 * first seen. A requirement that no longer matches its base and does not
 * match the proposal either has moved under the change, so applying the delta
 * would overwrite somebody else's accepted update.
 */
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

import { readProjectConfig } from './project-config.js';
import { assembleReferenceIndex } from './references.js';
import type { ResolvedOpenSpecRoot } from './root-selection.js';
import { gitHeadRevision, gitHistoryHasText } from './store/git.js';
import {
  extractRequirementsSection,
  normalizeRequirementName,
  parseDeltaSpec,
} from './parsers/requirement-blocks.js';
import { parseDeltaTarget } from './specs-apply.js';
import { discoverSpecFiles } from '../utils/spec-discovery.js';

export const SPEC_BASE_FILENAME = '.openspec-base.yaml';

export type RequirementOperation = 'added' | 'modified' | 'removed' | 'renamed';

/**
 * - `pending`: the owning spec has not taken this update, and nothing it depends on has moved.
 * - `accepted`: the owning spec already reads the way the delta proposes.
 * - `stale`: the requirement changed in the owning spec after the change was planned.
 * - `conflict`: the delta cannot apply as written (the name is taken, or the requirement is gone).
 */
export type RequirementUpdateState = 'pending' | 'accepted' | 'stale' | 'conflict';

export interface RequirementUpdate {
  name: string;
  operation: RequirementOperation;
  state: RequirementUpdateState;
  detail?: string;
}

export type SpecUpdateState = RequirementUpdateState | 'unavailable';

export interface SpecUpdateStatus {
  /** Delta id inside the change, e.g. `auth` or `@team-specs/auth`. */
  delta: string;
  /** Capability id inside the owning root. */
  spec: string;
  /** Reference id of the owning root, or null when the change's own root owns the spec. */
  owner: string | null;
  /** The owning spec file, when the owning root is reachable on this machine. */
  specPath?: string;
  state: SpecUpdateState;
  /** Why the state is `unavailable`. */
  detail?: string;
  /** Revision of the owning root when the base was recorded. */
  plannedAgainst?: string;
  /** Revision the owning root has checked out now, when it differs from `plannedAgainst`. */
  ownerRevision?: string;
  /** Root directory of the owning checkout on this machine. */
  ownerPath?: string;
  requirements: RequirementUpdate[];
}

export function describeSpecOwner(update: Pick<SpecUpdateStatus, 'spec' | 'owner'>): string {
  return update.owner === null ? update.spec : `${update.spec} (in ${update.owner})`;
}

export interface SpecBaseEntry {
  revision?: string;
  requirements: Record<string, string>;
}

export interface SpecBaseFile {
  version: 1;
  specs: Record<string, SpecBaseEntry>;
}

function normalizeBlock(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').trim();
}

function sameBlock(a: string, b: string): boolean {
  return normalizeBlock(a) === normalizeBlock(b);
}

// -----------------------------------------------------------------------------
// Planning base
// -----------------------------------------------------------------------------

export async function readSpecBase(changeDir: string): Promise<SpecBaseFile> {
  let content: string;
  try {
    content = await fs.readFile(path.join(changeDir, SPEC_BASE_FILENAME), 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return { version: 1, specs: {} };
    throw error;
  }

  const parsed: unknown = parseYaml(content);
  const specs: Record<string, SpecBaseEntry> = {};
  const rawSpecs = (parsed as { specs?: unknown } | null)?.specs;
  if (rawSpecs && typeof rawSpecs === 'object') {
    for (const [delta, value] of Object.entries(rawSpecs as Record<string, unknown>)) {
      const entry = value as { revision?: unknown; requirements?: unknown } | null;
      const requirements: Record<string, string> = {};
      if (entry?.requirements && typeof entry.requirements === 'object') {
        for (const [name, text] of Object.entries(entry.requirements as Record<string, unknown>)) {
          if (typeof text === 'string') requirements[name] = text;
        }
      }
      specs[delta] = {
        ...(typeof entry?.revision === 'string' ? { revision: entry.revision } : {}),
        requirements,
      };
    }
  }
  return { version: 1, specs };
}

const SPEC_BASE_HEADER =
  '# Written by OpenSpec. Commit this file with the change.\n' +
  '# It records what each requirement this change modifies, removes or renames\n' +
  '# said when the change was planned, so a later update to the same requirement\n' +
  '# is noticed instead of overwritten. Run `openspec rebase <change>` after\n' +
  '# reconciling the deltas with the current specs.\n' +
  '# A repository that owns one of these specs takes its update by running\n' +
  '# `openspec sync <path to this change folder>` from its own checkout.\n';

async function writeSpecBase(changeDir: string, base: SpecBaseFile): Promise<void> {
  const file = path.join(changeDir, SPEC_BASE_FILENAME);
  if (Object.keys(base.specs).length === 0) {
    await fs.rm(file, { force: true });
    return;
  }
  await fs.writeFile(file, SPEC_BASE_HEADER + stringifyYaml(base, { lineWidth: 0 }));
}

// -----------------------------------------------------------------------------
// Owning roots
// -----------------------------------------------------------------------------

export interface OwningRoot {
  specsDir: string;
  rootPath: string;
}

export interface OwningRoots {
  /** Specs directory of every reference id a delta may be aimed at. */
  available: Map<string, OwningRoot>;
  /** Why a reference id a delta names cannot be used. */
  problems: Map<string, OwningRootProblem>;
}

export interface OwningRootProblem {
  /**
   * `invalid`: the delta path or the config is wrong, and stays wrong on every machine.
   * `unreachable`: the root is declared but not usable on this machine.
   */
  kind: 'invalid' | 'unreachable';
  message: string;
}

/** The reference ids the deltas of a change are aimed at. */
export async function findReferencedOwners(changeDir: string): Promise<string[]> {
  const owners = new Set<string>();
  for (const { id } of await discoverSpecFiles(path.join(changeDir, 'specs'))) {
    const { ref } = parseDeltaTarget(id);
    if (ref !== null) owners.add(ref);
  }
  return [...owners].sort();
}

/**
 * Resolve the referenced roots a change's deltas are aimed at. A delta may
 * only name a root the change's own root declares under `references:`, so
 * which specs a repo's changes may propose edits to is a reviewed line of
 * config, not something a delta path decides.
 */
export async function resolveOwningRoots(
  root: ResolvedOpenSpecRoot,
  owners: string[]
): Promise<OwningRoots> {
  const result: OwningRoots = { available: new Map(), problems: new Map() };
  if (owners.length === 0) return result;

  const declared = readProjectConfig(root.path)?.references ?? [];
  const wanted = declared.filter((entry) => owners.includes(entry.id));
  const index =
    wanted.length > 0
      ? await assembleReferenceIndex({ references: wanted, resolvedRoot: root, includeSpecs: false })
      : [];

  for (const owner of owners) {
    if (owner === '') {
      result.problems.set(owner, {
        kind: 'invalid',
        message: `'@' needs a reference id: specs/@<reference>/<capability>/spec.md.`,
      });
      continue;
    }
    if (root.storeId === owner) {
      result.problems.set(owner, {
        kind: 'invalid',
        message: `'${owner}' is this root. Write the delta at specs/<capability>/spec.md, without the @${owner} folder.`,
      });
      continue;
    }
    if (!wanted.some((entry) => entry.id === owner)) {
      result.problems.set(owner, {
        kind: 'invalid',
        message: `'${owner}' is not listed under references: in openspec/config.yaml, so this change cannot propose updates to its specs.`,
      });
      continue;
    }
    const entry = index.find((candidate) => candidate.store_id === owner);
    if (!entry?.root) {
      const reason = entry?.status[0];
      result.problems.set(owner, {
        kind: 'unreachable',
        message: reason
          ? `${reason.message}${reason.fix ? ` ${reason.fix}` : ''}`
          : `'${owner}' could not be resolved.`,
      });
      continue;
    }
    result.available.set(owner, {
      rootPath: entry.root,
      specsDir: path.join(entry.root, 'openspec', 'specs'),
    });
  }
  return result;
}

// -----------------------------------------------------------------------------
// State
// -----------------------------------------------------------------------------

async function readRequirementBlocks(specFile: string): Promise<Map<string, string> | null> {
  let content: string;
  try {
    content = await fs.readFile(specFile, 'utf-8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
  const blocks = new Map<string, string>();
  for (const block of extractRequirementsSection(content).bodyBlocks) {
    blocks.set(normalizeRequirementName(block.name), block.raw);
  }
  return blocks;
}

function summarize(requirements: RequirementUpdate[]): RequirementUpdateState {
  for (const state of ['conflict', 'stale', 'pending'] as const) {
    if (requirements.some((requirement) => requirement.state === state)) return state;
  }
  return 'accepted';
}

/** The requirement names a delta needs a base for, with the name they have in the owning spec today. */
function basedRequirements(plan: ReturnType<typeof parseDeltaSpec>): string[] {
  const renamedFrom = new Map(
    plan.renamed.map(({ from, to }) => [normalizeRequirementName(to), normalizeRequirementName(from)])
  );
  const names = new Set<string>();
  for (const block of plan.modified) {
    const name = normalizeRequirementName(block.name);
    names.add(renamedFrom.get(name) ?? name);
  }
  for (const name of plan.removed) names.add(normalizeRequirementName(name));
  for (const { from } of plan.renamed) names.add(normalizeRequirementName(from));
  return [...names];
}

/**
 * A proposed requirement that no longer matches the owning spec may still have
 * been accepted: a later change can have moved the requirement on. The owning
 * repo's history settles it, so an accepted change is not reported as stale
 * forever. Without history (a shallow clone, no Git) the state stays as it was.
 */
async function settleFromHistory(
  requirements: RequirementUpdate[],
  plan: ReturnType<typeof parseDeltaSpec>,
  owner: { rootPath: string; specPath: string; since?: string; label: string }
): Promise<void> {
  const proposed = new Map(
    [...plan.added, ...plan.modified].map((block) => [normalizeRequirementName(block.name), block.raw.trim()])
  );
  const file = path.relative(owner.rootPath, owner.specPath);
  for (const requirement of requirements) {
    if (requirement.state !== 'stale' && requirement.state !== 'conflict') continue;
    const text = proposed.get(requirement.name);
    if (!text) continue;
    // Only commits after the planning base count: text that was there before
    // is what the change set out to replace.
    if (await gitHistoryHasText(owner.rootPath, file, text, owner.since)) {
      requirement.state = 'accepted';
      requirement.detail = `${owner.label} has changed it again since`;
    }
  }
}

function assessDelta(
  plan: ReturnType<typeof parseDeltaSpec>,
  current: Map<string, string>,
  base: Record<string, string>,
  ownerLabel: string
): RequirementUpdate[] {
  const updates: RequirementUpdate[] = [];
  const renamedFrom = new Map(
    plan.renamed.map(({ from, to }) => [normalizeRequirementName(to), normalizeRequirementName(from)])
  );
  const movedDetail = `changed in ${ownerLabel} after this change was planned`;

  for (const { from, to } of plan.renamed) {
    const fromName = normalizeRequirementName(from);
    const toName = normalizeRequirementName(to);
    const name = `${fromName} → ${toName}`;
    const currentFrom = current.get(fromName);
    if (currentFrom === undefined) {
      updates.push(
        current.has(toName)
          ? { name, operation: 'renamed', state: 'accepted' }
          : { name, operation: 'renamed', state: 'conflict', detail: `"${fromName}" is not in ${ownerLabel}` }
      );
    } else if (base[fromName] !== undefined && !sameBlock(currentFrom, base[fromName])) {
      updates.push({ name, operation: 'renamed', state: 'stale', detail: movedDetail });
    } else {
      updates.push({ name, operation: 'renamed', state: 'pending' });
    }
  }

  for (const name of plan.removed.map(normalizeRequirementName)) {
    const currentBlock = current.get(name);
    if (currentBlock === undefined) {
      updates.push({ name, operation: 'removed', state: 'accepted' });
    } else if (base[name] !== undefined && !sameBlock(currentBlock, base[name])) {
      updates.push({ name, operation: 'removed', state: 'stale', detail: movedDetail });
    } else {
      updates.push({ name, operation: 'removed', state: 'pending' });
    }
  }

  for (const block of plan.modified) {
    const name = normalizeRequirementName(block.name);
    const sourceName = renamedFrom.get(name) ?? name;
    const currentBlock = current.get(name) ?? current.get(sourceName);
    const baseBlock = base[sourceName];
    if (currentBlock === undefined) {
      updates.push({ name, operation: 'modified', state: 'conflict', detail: `not in ${ownerLabel}` });
    } else if (sameBlock(currentBlock, block.raw)) {
      updates.push({ name, operation: 'modified', state: 'accepted' });
    } else if (baseBlock !== undefined && !sameBlock(currentBlock, baseBlock)) {
      updates.push({ name, operation: 'modified', state: 'stale', detail: movedDetail });
    } else {
      updates.push({ name, operation: 'modified', state: 'pending' });
    }
  }

  for (const block of plan.added) {
    const name = normalizeRequirementName(block.name);
    const currentBlock = current.get(name);
    if (currentBlock === undefined) {
      updates.push({ name, operation: 'added', state: 'pending' });
    } else if (sameBlock(currentBlock, block.raw)) {
      updates.push({ name, operation: 'added', state: 'accepted' });
    } else {
      updates.push({
        name,
        operation: 'added',
        state: 'conflict',
        detail: `${ownerLabel} already has a different requirement with this name`,
      });
    }
  }

  return updates;
}

export interface AssessSpecUpdatesOptions {
  /**
   * Record the planning base of any requirement that has none yet. Commands
   * that run during planning pass this so the base is captured in the session
   * that wrote the delta, without the agent having to remember a step.
   */
  recordBase?: boolean;
  /** Replace the recorded base with what the owning specs say now. */
  rebase?: boolean;
  /**
   * Treat this specs directory as the owning root of `@<ownerId>` deltas and
   * ignore every other delta. Used from inside the owning root, where the
   * change is somebody else's and its own references do not apply.
   */
  owner?: { id: string; specsDir: string; rootPath: string };
}

/**
 * Report, for every delta in a change, which spec it is aimed at and whether
 * that spec has taken the update.
 */
export async function assessSpecUpdates(
  changeDir: string,
  root: ResolvedOpenSpecRoot,
  options: AssessSpecUpdatesOptions = {}
): Promise<SpecUpdateStatus[]> {
  const discovered = await discoverSpecFiles(path.join(changeDir, 'specs'));
  if (discovered.length === 0) return [];

  const owning: OwningRoots = options.owner
    ? {
        available: new Map([[options.owner.id, options.owner]]),
        problems: new Map(),
      }
    : await resolveOwningRoots(root, await findReferencedOwners(changeDir));

  const base = await readSpecBase(changeDir);
  let baseChanged = false;
  const revisions = new Map<string, string | null>();
  const revisionOf = async (rootPath: string): Promise<string | null> => {
    if (!revisions.has(rootPath)) revisions.set(rootPath, await gitHeadRevision(rootPath));
    return revisions.get(rootPath) ?? null;
  };

  const movedRevision = async (
    planned: string | undefined,
    rootPath: string
  ): Promise<{ ownerRevision?: string }> => {
    if (!planned) return {};
    const now = await revisionOf(rootPath);
    return now && now !== planned ? { ownerRevision: now } : {};
  };

  const statuses: SpecUpdateStatus[] = [];
  for (const { id, specFile } of discovered) {
    const { ref, capability } = parseDeltaTarget(id);
    if (options.owner && ref !== options.owner.id) continue;

    const owner = ref === null ? { specsDir: root.specsDir, rootPath: root.path } : owning.available.get(ref);
    if (!owner || capability === '') {
      statuses.push({
        delta: id,
        spec: capability,
        owner: ref,
        state: 'unavailable',
        detail:
          capability === ''
            ? `Name the capability: specs/@${ref}/<capability>/spec.md.`
            : (owning.problems.get(ref ?? '')?.message ?? `'${ref}' could not be resolved.`),
        requirements: [],
      });
      continue;
    }

    const specPath = path.join(owner.specsDir, ...capability.split('/'), 'spec.md');
    const plan = parseDeltaSpec(await fs.readFile(specFile, 'utf-8'));
    const current = (await readRequirementBlocks(specPath)) ?? new Map<string, string>();

    if (options.rebase) {
      delete base.specs[id];
      baseChanged = true;
    }
    if (options.recordBase || options.rebase) {
      const existing = base.specs[id];
      const requirements = { ...existing?.requirements };
      let recorded = false;
      for (const name of basedRequirements(plan)) {
        const block = current.get(name);
        if (requirements[name] === undefined && block !== undefined) {
          requirements[name] = `${normalizeBlock(block)}\n`;
          recorded = true;
        }
      }
      if (recorded || !existing) {
        // The revision is the one the first base was read at; later additions
        // to the same delta do not move it.
        const revision = existing?.revision ?? (await revisionOf(owner.rootPath));
        base.specs[id] = { ...(revision ? { revision } : {}), requirements };
        baseChanged = true;
      }
    }

    const baseEntry = base.specs[id];
    const requirements = assessDelta(
      plan,
      current,
      baseEntry?.requirements ?? {},
      ref === null ? 'the spec' : ref
    );
    await settleFromHistory(requirements, plan, {
      rootPath: owner.rootPath,
      specPath,
      since: baseEntry?.revision,
      label: ref === null ? 'the spec' : ref,
    });
    statuses.push({
      delta: id,
      spec: capability,
      owner: ref,
      specPath,
      state: summarize(requirements),
      ...(ref === null ? {} : { ownerPath: owner.rootPath }),
      ...(baseEntry?.revision ? { plannedAgainst: baseEntry.revision } : {}),
      // Only for a referenced root: the change's own repo moves with every commit.
      ...(ref === null ? {} : await movedRevision(baseEntry?.revision, owner.rootPath)),
      requirements,
    });
  }

  if (baseChanged) {
    try {
      await writeSpecBase(changeDir, base);
    } catch (error) {
      // A change on a read-only filesystem can still be read; it only loses
      // the record. Rebase exists to write it, so that one fails loudly.
      if (options.rebase) throw error;
    }
  }
  return statuses;
}
