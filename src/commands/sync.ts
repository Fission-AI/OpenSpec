/**
 * `openspec sync` and `openspec rebase`.
 *
 * sync runs in the root that owns the specs. It takes a change, from this root
 * or from anywhere else on disk, and writes the change's proposed updates into
 * this root's specs, for the owner to review and commit. It only ever writes
 * to the root it is standing in: a change in a code repo cannot push its
 * deltas into a shared spec repo, the spec repo pulls them in.
 *
 * rebase runs where the change lives. After the deltas have been reconciled
 * with specs that moved, it records the current specs as the new planning base.
 */
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import chalk from 'chalk';

import { resolveRootForCommand, toRootOutput, type ResolvedOpenSpecRoot } from '../core/root-selection.js';
import { readOptionalStoreMetadataState } from '../core/store/foundation.js';
import {
  buildUpdatedSpec,
  findSpecUpdates,
  writeUpdatedSpec,
  type SpecUpdate,
} from '../core/specs-apply.js';
import { assessSpecUpdates, describeSpecOwner, type SpecUpdateStatus } from '../core/spec-updates.js';
import { Validator } from '../core/validation/validator.js';
import { FileSystemUtils } from '../utils/file-system.js';
import { printSpecUpdates, specUpdateNextSteps } from './spec-updates-output.js';

export interface SyncOptions {
  dryRun?: boolean;
  json?: boolean;
}

export interface RebaseOptions {
  json?: boolean;
}

async function isDirectory(candidate: string): Promise<boolean> {
  try {
    return (await fs.stat(candidate)).isDirectory();
  } catch {
    return false;
  }
}

function isWithin(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

interface LocatedChange {
  dir: string;
  name: string;
  /** The change lives in the root that is being written to. */
  local: boolean;
}

async function locateChange(changeArg: string, root: ResolvedOpenSpecRoot): Promise<LocatedChange> {
  const named = path.join(root.changesDir, changeArg);
  const asPath = path.resolve(changeArg);
  const looksLikePath = changeArg.includes('/') || changeArg.includes(path.sep) || changeArg.startsWith('.');
  const dir = !looksLikePath && (await isDirectory(named)) ? named : asPath;
  if (!(await isDirectory(dir))) {
    throw new Error(
      `No change at '${changeArg}'. Pass the name of a change in this root, or the path to a change folder ` +
        `in another repo (for example ../web-app/openspec/changes/add-sso).`
    );
  }
  const canonicalDir = FileSystemUtils.canonicalizeExistingPath(dir);
  const canonicalChanges = (await isDirectory(root.changesDir))
    ? FileSystemUtils.canonicalizeExistingPath(root.changesDir)
    : root.changesDir;
  return { dir: canonicalDir, name: path.basename(canonicalDir), local: isWithin(canonicalChanges, canonicalDir) };
}

export async function syncCommand(changeArg: string, options: SyncOptions = {}): Promise<void> {
  const root = await resolveRootForCommand({}, { json: options.json, allowImplicitRoot: false });
  if (!root) return;

  const change = await locateChange(changeArg, root);

  let updates: SpecUpdate[];
  let statuses: SpecUpdateStatus[];
  if (change.local) {
    updates = await findSpecUpdates(change.dir, root.specsDir);
    statuses = (await assessSpecUpdates(change.dir, root)).filter((status) => status.owner === null);
  } else {
    // A change from elsewhere names this root by its store id. Without one
    // there is nothing to match its `@<id>` deltas against.
    const metadata = await readOptionalStoreMetadataState(root.path);
    if (!metadata) {
      throw new Error(
        `${root.path} has no store id, so a change in another repo cannot aim deltas at it. ` +
          `Only a store (an OpenSpec root with .openspec-store/store.yaml) can take updates from changes elsewhere.`
      );
    }
    const owner = { id: metadata.id, specsDir: root.specsDir, rootPath: root.path };
    updates = await findSpecUpdates(change.dir, root.specsDir, {
      referencedSpecsDirs: new Map([[owner.id, owner.specsDir]]),
      referencedOnly: true,
    });
    statuses = await assessSpecUpdates(change.dir, root, { owner });
    if (updates.length === 0) {
      throw new Error(
        `Change '${change.name}' proposes no updates to ${owner.id}. ` +
          `Its deltas for this root would be under ${path.join(change.dir, 'specs', `@${owner.id}`)}.`
      );
    }
  }

  if (updates.length === 0) {
    throw new Error(`Change '${change.name}' has no spec deltas to sync.`);
  }

  const blocked = statuses.filter((status) => status.state === 'stale' || status.state === 'conflict');
  if (blocked.length > 0) {
    if (options.json) {
      console.log(JSON.stringify({ synced: [], blocked: statuses, root: toRootOutput(root) }, null, 2));
    } else {
      printSpecUpdates(statuses);
      console.log();
      console.log(
        chalk.yellow(
          `Nothing was written. ${blocked.map(describeSpecOwner).join(', ')} moved after this change was planned.`
        )
      );
      console.log(
        `Reconcile in the change: update its deltas so they keep what was accepted since, ` +
          `run \`openspec rebase ${change.name}\` there, then sync again.`
      );
    }
    process.exitCode = 1;
    return;
  }

  const statusByDelta = new Map(statuses.map((status) => [status.delta, status]));
  const pending = updates.filter((update) => statusByDelta.get(update.id)?.state !== 'accepted');

  // Build and check every spec before writing any, so a refusal leaves the
  // checkout exactly as it was.
  const prepared: Array<{
    update: SpecUpdate;
    rebuilt: string;
    counts: { added: number; modified: number; removed: number; renamed: number };
  }> = [];
  for (const update of pending) {
    const built = await buildUpdatedSpec(update, change.name, { silent: true });
    if (built.noRequirementBlocks) {
      throw new Error(
        `Syncing '${update.id}' would leave ${update.capability} with no requirements. ` +
          `Retire the spec by hand in this root if that is intended.`
      );
    }
    const report = await new Validator().validateSpecContent(update.capability, built.rebuilt);
    if (!report.valid) {
      const errors = report.issues.filter((issue) => issue.level === 'ERROR').map((issue) => issue.message);
      throw new Error(`Syncing '${update.id}' would write an invalid spec: ${errors.join('; ')}`);
    }
    prepared.push({ update, rebuilt: built.rebuilt, counts: built.counts });
  }

  if (!options.dryRun) {
    for (const { update, rebuilt, counts } of prepared) {
      await writeUpdatedSpec(update, rebuilt, counts, { silent: true });
    }
  }

  const synced = prepared.map(({ update, counts }) => ({
    spec: update.capability,
    path: update.target,
    created: !update.exists,
    ...counts,
  }));
  const alreadyAccepted = updates.length - pending.length;

  if (options.json) {
    console.log(
      JSON.stringify(
        { synced, alreadyAccepted, dryRun: options.dryRun === true, root: toRootOutput(root) },
        null,
        2
      )
    );
    return;
  }

  if (synced.length === 0) {
    console.log(`Nothing to sync: these specs already say what '${change.name}' proposes.`);
    return;
  }
  console.log(options.dryRun ? `Would update from '${change.name}':` : `Updated from '${change.name}':`);
  for (const entry of synced) {
    const parts = [
      entry.added ? `+${entry.added} added` : '',
      entry.modified ? `~${entry.modified} modified` : '',
      entry.removed ? `-${entry.removed} removed` : '',
      entry.renamed ? `→${entry.renamed} renamed` : '',
    ].filter(Boolean);
    console.log(`  ${path.relative(root.path, entry.path)}${entry.created ? ' (new)' : ''}: ${parts.join(', ')}`);
  }
  if (!options.dryRun) {
    console.log();
    console.log('Nothing is committed. Review with `git diff`, then commit and open a pull request the usual way.');
  }
}

export async function rebaseCommand(changeName: string, options: RebaseOptions = {}): Promise<void> {
  const root = await resolveRootForCommand({}, { json: options.json, allowImplicitRoot: false });
  if (!root) return;

  const changeDir = path.join(root.changesDir, changeName);
  if (!(await isDirectory(changeDir))) {
    throw new Error(`Change '${changeName}' not found in ${root.changesDir}.`);
  }

  const specUpdates = await assessSpecUpdates(changeDir, root, { rebase: true });
  if (options.json) {
    console.log(JSON.stringify({ changeName, specUpdates, root: toRootOutput(root) }, null, 2));
    return;
  }
  if (specUpdates.length === 0) {
    console.log(`Change '${changeName}' has no spec deltas.`);
    return;
  }
  console.log(`Recorded the current specs as the planning base of '${changeName}'.`);
  console.log();
  printSpecUpdates(specUpdates);
  for (const step of specUpdateNextSteps(specUpdates, { name: changeName, dir: changeDir })) {
    console.log(`Next: ${step}`);
  }
}
