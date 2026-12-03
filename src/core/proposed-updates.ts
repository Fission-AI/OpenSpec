/**
 * Proposed updates to specs another root owns.
 *
 * A change proposes edits to its own root's specs through the delta files in
 * its `specs/` folder. An edit it proposes to a spec a referenced root owns
 * goes in `spec-updates/<reference>/<capability>/spec.md` instead. Nothing in
 * OpenSpec applies a file in that folder: it stays in the change, and whoever
 * can write to the owning root takes it up there.
 *
 * OpenSpec stores nothing about a proposal's fate. This module only reports
 * what can be read right now: whether the checkout of the owning root on this
 * machine already says what the file proposes, and whether the requirements
 * it touches changed since the revision the file says it was written against.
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
import { discoverSpecFiles } from '../utils/spec-discovery.js';
import { PROPOSED_UPDATES_DIR } from '../utils/proposed-updates-dir.js';
export { PROPOSED_UPDATES_DIR };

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
  /** The file inside the change, e.g. `spec-updates/team-specs/auth/spec.md`. */
  file: string;
  /** The change's name for the owning root, from `references:`. Empty when the file is a delta for the change's own root. */
  reference: string;
  /** Capability id inside the owning root. */
  spec: string;
  /** Revision of the owning root the file says it was written against. */
  base?: string;
  /** The checkout the findings were read from. Absent when the root is not reachable here. */
  comparedWith?: CheckoutDescription & { root: string; specPath: string };
  /** Why nothing was compared. */
  unavailable?: string;
  requirements: ProposedRequirement[];
  /** Other requirements of the same spec that changed since the base, e.g. `SSO login (added)`. */
  alsoChangedSinceBase?: string[];
}

const BASE_LINE = /<!--[^>]*?\brevision ([0-9a-f]{7,40})\b[^>]*-->/i;

/** The revision a delta says it was written against, from a comment before its first heading. */
export function readBaseRevision(deltaContent: string): string | undefined {
  const firstHeading = deltaContent.search(/^#/m);
  const preamble = firstHeading === -1 ? deltaContent : deltaContent.slice(0, firstHeading);
  return BASE_LINE.exec(preamble)?.[1];
}

/**
 * Report on every proposed update of a change, and on every delta for the
 * change's own root that names a base revision (a proposal taken up from
 * another repository keeps the line it came with).
 * Reads only: nothing is written to the change or to the owning root.
 */
export async function findProposedUpdates(
  changeDir: string,
  root: ResolvedOpenSpecRoot
): Promise<ProposedUpdate[]> {
  const files: Array<{ file: string; reference: string; spec: string; content: string; base?: string }> = [];
  for (const { id, specFile } of await discoverSpecFiles(path.join(changeDir, PROPOSED_UPDATES_DIR))) {
    const [reference, ...capability] = id.split('/');
    const content = await fs.readFile(specFile, 'utf-8');
    files.push({
      file: `${PROPOSED_UPDATES_DIR}/${id}/spec.md`,
      reference,
      spec: capability.join('/'),
      content,
      base: readBaseRevision(content),
    });
  }
  for (const { id, specFile } of await discoverSpecFiles(path.join(changeDir, 'specs'))) {
    const content = await fs.readFile(specFile, 'utf-8');
    const base = readBaseRevision(content);
    if (base) files.push({ file: `specs/${id}/spec.md`, reference: '', spec: id, content, base });
  }
  if (files.length === 0) return [];

  const owning = await resolveOwningRoots(root, await findReferencedOwners(changeDir));
  const thisRoot: OwningRoot = { rootPath: root.path, specsDir: path.join(root.path, 'openspec', 'specs') };
  const checkouts = new Map<string, CheckoutDescription>();
  const updates: ProposedUpdate[] = [];

  for (const { file, reference, spec, content, base } of files) {
    const named = { file, reference, spec, ...(base ? { base } : {}) };
    const owner = reference === '' ? thisRoot : owning.available.get(reference);
    if (!owner || spec === '') {
      updates.push({
        ...named,
        unavailable:
          spec === ''
            ? `Name the capability: ${PROPOSED_UPDATES_DIR}/${reference}/<capability>/spec.md.`
            : (owning.problems.get(reference)?.message ?? `'${reference}' could not be resolved.`),
        requirements: [],
      });
      continue;
    }

    if (!checkouts.has(owner.rootPath)) checkouts.set(owner.rootPath, await describeCheckout(owner.rootPath));
    const specPath = path.join(owner.specsDir, ...spec.split('/'), 'spec.md');
    const comparedWith = { ...checkouts.get(owner.rootPath)!, root: owner.rootPath, specPath };
    const where = reference || 'this repository';
    const inRoot = path.relative(owner.rootPath, specPath).split(path.sep).join('/');

    // `null` means Git could not produce the file at that revision.
    const baseText = base ? await gitFileAtRevision(owner.rootPath, base, inRoot) : undefined;
    if (baseText === null) {
      // A revision this checkout does not have is also what a repointed
      // reference looks like, so nothing is compared: the spec found here may
      // not be the one the update was written for.
      updates.push({
        ...named,
        comparedWith,
        unavailable:
          `revision ${base!.slice(0, 7)} is not in ${reference ? `your checkout of ${reference}` : 'this repository'}. ` +
          `Either it was not fetched (a shallow clone, a commit that was never pushed), or ${where} is not the repository this update was written for.`,
        requirements: [],
      });
      continue;
    }

    const currentText = await readIfPresent(specPath);
    if (currentText === '' && baseText) {
      updates.push({
        ...named,
        comparedWith,
        unavailable: `${inRoot} is no longer in ${where} (it was at ${base!.slice(0, 7)}). It was moved or removed.`,
        requirements: [],
      });
      continue;
    }

    const current = requirementBlocks(currentText);
    const atBase = baseText === undefined ? undefined : requirementBlocks(baseText);
    const plan = parseDeltaSpec(content);
    updates.push({
      ...named,
      comparedWith,
      requirements: assessDelta(plan, current, atBase),
      ...(atBase ? { alsoChangedSinceBase: otherChanges(plan, current, atBase) } : {}),
    });
  }
  return updates;
}

export interface OpenProposal {
  change: string;
  archived: boolean;
  updates: ProposedUpdate[];
}

/** True while a proposed update has something the owning spec does not say. */
export function isOpen(update: ProposedUpdate): boolean {
  return (
    update.reference !== '' &&
    (update.unavailable !== undefined || update.requirements.some((r) => r.finding !== 'in_spec'))
  );
}

/**
 * Every change of a root, archived ones included, that still proposes
 * something a referenced root's spec does not say. Derived on each call from
 * the files: archiving a change does not hide what it proposed.
 */
export async function findOpenProposals(root: ResolvedOpenSpecRoot): Promise<OpenProposal[]> {
  const open: OpenProposal[] = [];
  for (const [dir, archived] of [
    [root.changesDir, false],
    [root.archiveDir, true],
  ] as const) {
    let names: string[];
    try {
      names = (await fs.readdir(dir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && (archived || entry.name !== 'archive'))
        .map((entry) => entry.name)
        .sort();
    } catch {
      continue;
    }
    for (const name of names) {
      const changeDir = path.join(dir, name);
      if ((await findReferencedOwners(changeDir)).length === 0) continue;
      const updates = (await findProposedUpdates(changeDir, root)).filter(isOpen);
      if (updates.length > 0) open.push({ change: name, archived, updates });
    }
  }
  return open;
}

// -----------------------------------------------------------------------------
// Owning roots
// -----------------------------------------------------------------------------

export interface OwningRoot {
  specsDir: string;
  rootPath: string;
}

export interface OwningRoots {
  /** Specs directory of every reference id the change proposes updates for. */
  available: Map<string, OwningRoot>;
  /** Why a reference id the change names cannot be used. */
  problems: Map<string, OwningRootProblem>;
}

export interface OwningRootProblem {
  /**
   * `invalid`: the folder name or the config is wrong, and stays wrong on every machine.
   * `unreachable`: the root is declared but not usable on this machine.
   */
  kind: 'invalid' | 'unreachable';
  message: string;
}

/** The reference ids a change's proposed updates are for. */
export async function findReferencedOwners(changeDir: string): Promise<string[]> {
  try {
    return (await fs.readdir(path.join(changeDir, PROPOSED_UPDATES_DIR), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return [];
    throw error;
  }
}

/**
 * Resolve the referenced roots a change's proposed updates are for. A folder
 * under `spec-updates/` may only name a root the change's own root declares
 * under `references:`, so which specs a repo's changes may propose edits to
 * is a reviewed line of config, not something a folder name decides.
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
    if (root.storeId === owner) {
      result.problems.set(owner, {
        kind: 'invalid',
        message: `'${owner}' is this root. Write the delta at specs/<capability>/spec.md instead.`,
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
