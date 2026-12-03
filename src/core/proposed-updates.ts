/**
 * Proposed updates to specs another root owns.
 *
 * A change proposes edits to specs through its delta files. A delta at
 * `specs/<capability>/spec.md` is for the change's own root. A delta at
 * `specs/@<reference>/<capability>/spec.md` is for a spec a referenced root
 * owns. The change never writes there: the proposal stays in the change, and
 * whoever owns that root takes it up in their own checkout.
 *
 * OpenSpec stores nothing about a proposal's fate. This module only reports
 * what can be read right now: whether the checkout of the owning root on this
 * machine already says what the delta proposes, and whether the requirements
 * it touches changed since the revision the delta says it was written against.
 * Whether an update was reviewed, merged or accepted is not something a local
 * checkout can show, so nothing here claims it.
 */
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

import { readProjectConfig } from './project-config.js';
import { assembleReferenceIndex } from './references.js';
export { baseLine } from './references.js';
import type { ResolvedOpenSpecRoot } from './root-selection.js';
import { describeCheckout, gitFileAtRevision, type CheckoutDescription } from './store/git.js';
import {
  extractRequirementsSection,
  normalizeRequirementName,
  parseDeltaSpec,
} from './parsers/requirement-blocks.js';
import { parseDeltaTarget } from './specs-apply.js';
import { discoverSpecFiles } from '../utils/spec-discovery.js';

export type RequirementOperation = 'added' | 'modified' | 'removed' | 'renamed';

/**
 * What the owning spec, as checked out on this machine, shows for one
 * proposed requirement.
 *
 * - `not_in_spec`: the spec does not say this yet, and the requirement has not changed since the base.
 * - `in_spec`: the spec already reads the way the delta proposes.
 * - `changed`: the requirement reads differently from both the base and the proposal.
 * - `cannot_apply`: the delta does not fit the spec (the name is taken, or the requirement is gone).
 */
export type RequirementFinding = 'not_in_spec' | 'in_spec' | 'changed' | 'cannot_apply';

export interface ProposedRequirement {
  name: string;
  operation: RequirementOperation;
  finding: RequirementFinding;
  detail?: string;
}

export interface ProposedUpdate {
  /** Delta id inside the change, e.g. `@team-specs/auth`. */
  delta: string;
  /** The change's name for the owning root, from `references:`. Empty when the delta is for the change's own root. */
  reference: string;
  /** Capability id inside the owning root. */
  spec: string;
  /** Revision of the owning root the delta says it was written against. */
  base?: string;
  /** False when the base revision is not in the owning checkout's history, so nothing could be compared with it. */
  baseReadable?: boolean;
  /** The checkout the findings were read from. Absent when the root is not reachable here. */
  comparedWith?: CheckoutDescription & { root: string; specPath: string };
  /** Why nothing was compared. */
  unavailable?: string;
  requirements: ProposedRequirement[];
  /** Other requirements of the same spec that changed since the base, e.g. `SSO login (added)`. */
  alsoChangedSinceBase?: string[];
}

const BASE_LINE = /<!--[^>]*?@([0-9a-f]{7,40})\b[^>]*-->/i;

/** The revision a delta says it was written against, from a comment before its first heading. */
export function readBaseRevision(deltaContent: string): string | undefined {
  const firstHeading = deltaContent.search(/^#/m);
  const preamble = firstHeading === -1 ? deltaContent : deltaContent.slice(0, firstHeading);
  return BASE_LINE.exec(preamble)?.[1];
}

/**
 * Report on every delta of a change that is for a referenced root, and on
 * every delta for the change's own root that names a base revision (a
 * proposal adopted from another repository keeps the line it came with).
 * Reads only: nothing is written to the change or to the owning root.
 */
export async function findProposedUpdates(
  changeDir: string,
  root: ResolvedOpenSpecRoot
): Promise<ProposedUpdate[]> {
  const deltas: Array<{ id: string; content: string; base?: string }> = [];
  for (const { id, specFile } of await discoverSpecFiles(path.join(changeDir, 'specs'))) {
    const content = await fs.readFile(specFile, 'utf-8');
    const base = readBaseRevision(content);
    // A delta for this root is only reported when it names a base revision.
    if (parseDeltaTarget(id).ref !== null || base) deltas.push({ id, content, base });
  }
  if (deltas.length === 0) return [];

  const owning = await resolveOwningRoots(root, await findReferencedOwners(changeDir));
  const thisRoot: OwningRoot = { rootPath: root.path, specsDir: path.join(root.path, 'openspec', 'specs') };
  const checkouts = new Map<string, CheckoutDescription>();
  const updates: ProposedUpdate[] = [];

  for (const { id, content, base } of deltas) {
    const { ref, capability } = parseDeltaTarget(id);
    const reference = ref ?? '';
    const owner = ref === null ? thisRoot : owning.available.get(reference);

    if (!owner || capability === '') {
      updates.push({
        delta: id,
        reference,
        spec: capability,
        ...(base ? { base } : {}),
        unavailable:
          capability === ''
            ? `Name the capability: specs/@${reference}/<capability>/spec.md.`
            : (owning.problems.get(reference)?.message ?? `'${reference}' could not be resolved.`),
        requirements: [],
      });
      continue;
    }

    if (!checkouts.has(owner.rootPath)) checkouts.set(owner.rootPath, await describeCheckout(owner.rootPath));
    const specPath = path.join(owner.specsDir, ...capability.split('/'), 'spec.md');
    const current = requirementBlocks(await readIfPresent(specPath));
    const baseText = base
      ? await gitFileAtRevision(owner.rootPath, base, path.relative(owner.rootPath, specPath))
      : undefined;
    // `null` means Git could not produce the file at that revision.
    const atBase = baseText === undefined || baseText === null ? undefined : requirementBlocks(baseText);
    const plan = parseDeltaSpec(content);

    updates.push({
      delta: id,
      reference,
      spec: capability,
      ...(base ? { base, baseReadable: atBase !== undefined } : {}),
      comparedWith: { ...checkouts.get(owner.rootPath)!, root: owner.rootPath, specPath },
      requirements: assessDelta(plan, current, atBase),
      ...(atBase ? { alsoChangedSinceBase: otherChanges(plan, current, atBase) } : {}),
    });
  }
  return updates;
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
// Findings
// -----------------------------------------------------------------------------

async function readIfPresent(file: string): Promise<string> {
  try {
    return await fs.readFile(file, 'utf-8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return '';
    throw error;
  }
}

function requirementBlocks(specContent: string): Map<string, string> {
  const blocks = new Map<string, string>();
  for (const block of extractRequirementsSection(specContent).bodyBlocks) {
    blocks.set(normalizeRequirementName(block.name), block.raw.replace(/\r\n?/g, '\n').trim());
  }
  return blocks;
}

function same(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && b !== undefined && a.replace(/\r\n?/g, '\n').trim() === b.replace(/\r\n?/g, '\n').trim();
}

/**
 * `atBase` is the spec's requirements at the delta's base revision, or
 * undefined when there is no readable base. Without it a requirement that
 * differs from the proposal is reported as `not_in_spec`: there is nothing to
 * tell a changed requirement from an untouched one.
 */
function assessDelta(
  plan: ReturnType<typeof parseDeltaSpec>,
  current: Map<string, string>,
  atBase: Map<string, string> | undefined
): ProposedRequirement[] {
  const found: ProposedRequirement[] = [];
  const moved = (name: string): boolean =>
    atBase !== undefined && !same(current.get(name), atBase.get(name));
  const renamedFrom = new Map(
    plan.renamed.map(({ from, to }) => [normalizeRequirementName(to), normalizeRequirementName(from)])
  );

  for (const { from, to } of plan.renamed) {
    const fromName = normalizeRequirementName(from);
    const toName = normalizeRequirementName(to);
    const name = `${fromName} → ${toName}`;
    if (!current.has(fromName)) {
      found.push(
        current.has(toName)
          ? { name, operation: 'renamed', finding: 'in_spec' }
          : { name, operation: 'renamed', finding: 'cannot_apply', detail: `the spec has no "${fromName}"` }
      );
    } else {
      found.push({ name, operation: 'renamed', finding: moved(fromName) ? 'changed' : 'not_in_spec' });
    }
  }

  for (const name of plan.removed.map(normalizeRequirementName)) {
    if (!current.has(name)) found.push({ name, operation: 'removed', finding: 'in_spec' });
    else found.push({ name, operation: 'removed', finding: moved(name) ? 'changed' : 'not_in_spec' });
  }

  for (const block of plan.modified) {
    const name = normalizeRequirementName(block.name);
    const sourceName = renamedFrom.get(name) ?? name;
    const currentBlock = current.get(name) ?? current.get(sourceName);
    if (currentBlock === undefined) {
      found.push({ name, operation: 'modified', finding: 'cannot_apply', detail: 'the spec has no requirement with this name' });
    } else if (same(currentBlock, block.raw)) {
      found.push({ name, operation: 'modified', finding: 'in_spec' });
    } else {
      found.push({ name, operation: 'modified', finding: moved(sourceName) ? 'changed' : 'not_in_spec' });
    }
  }

  for (const block of plan.added) {
    const name = normalizeRequirementName(block.name);
    const currentBlock = current.get(name);
    if (currentBlock === undefined) found.push({ name, operation: 'added', finding: 'not_in_spec' });
    else if (same(currentBlock, block.raw)) found.push({ name, operation: 'added', finding: 'in_spec' });
    else {
      found.push({
        name,
        operation: 'added',
        finding: 'cannot_apply',
        detail: 'the spec has a different requirement with this name',
      });
    }
  }
  return found;
}

/**
 * Requirements the delta does not touch that changed in the spec since the
 * base. Text comparison cannot say whether they matter to this change, so
 * they are listed for whoever reads the report to judge.
 */
function otherChanges(
  plan: ReturnType<typeof parseDeltaSpec>,
  current: Map<string, string>,
  atBase: Map<string, string>
): string[] {
  const touched = new Set<string>([
    ...plan.added.map((block) => normalizeRequirementName(block.name)),
    ...plan.modified.map((block) => normalizeRequirementName(block.name)),
    ...plan.removed.map(normalizeRequirementName),
    ...plan.renamed.flatMap(({ from, to }) => [normalizeRequirementName(from), normalizeRequirementName(to)]),
  ]);
  const changes: string[] = [];
  for (const [name, text] of current) {
    if (touched.has(name)) continue;
    if (!atBase.has(name)) changes.push(`${name} (added)`);
    else if (!same(text, atBase.get(name))) changes.push(`${name} (changed)`);
  }
  for (const name of atBase.keys()) {
    if (!touched.has(name) && !current.has(name)) changes.push(`${name} (removed)`);
  }
  return changes;
}
