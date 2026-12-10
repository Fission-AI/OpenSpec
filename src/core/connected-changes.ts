/**
 * Changes that live somewhere other than the root a command runs in.
 *
 * A project that keeps its specs in a store drafts its changes in its own
 * checkout. Two questions follow, one from each side:
 *
 * - From the store: which changes in connected projects carry spec updates
 *   that have not been published here yet? (`incoming`)
 * - From the project: which changes are being planned in the store itself,
 *   where the team shares them? (`storeChanges`)
 *
 * Both are read from disk on every call. Nothing is recorded, so there is no
 * state to drift: a spec update counts as published once the store's archive
 * holds the change.
 */

import { promises as fs } from 'node:fs';
import * as path from 'node:path';

import { readKnownProjects } from './known-projects.js';
import { readStorePointer } from './project-config.js';
import { readOptionalStoreMetadataState } from './store/foundation.js';
import { gitWorktreePaths } from './store/git.js';
import { discoverSpecFiles } from '../utils/spec-discovery.js';
import { getTaskProgressForChange } from '../utils/task-progress.js';
import { FileSystemUtils } from '../utils/file-system.js';
import type { ResolvedOpenSpecRoot } from './root-selection.js';

const ARCHIVE_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}-/;

export interface IncomingSpecUpdate {
  /** The change name, without an archive date prefix. */
  name: string;
  /** The project checkout that holds the change. */
  from: string;
  state: 'active' | 'archived';
  completedTasks: number;
  totalTasks: number;
  /** The specs in this root the change proposes to update. */
  specs: string[];
  /** Run in this root to apply the updates here and record the change. */
  publish: string;
}

export interface StoreChange {
  name: string;
  completedTasks: number;
  totalTasks: number;
}

async function directoryNames(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

function bareName(entry: string): string {
  return ARCHIVE_DATE_PREFIX.test(entry) ? entry.slice(11) : entry;
}

function canonical(target: string): string {
  try {
    return FileSystemUtils.canonicalizeExistingPath(target);
  } catch {
    return path.resolve(target);
  }
}

function shellArg(value: string): string {
  return /^[A-Za-z0-9._\/-]+$/.test(value) ? value : `"${value}"`;
}

/**
 * Spec updates waiting in connected projects. Only a store has any: a root
 * without store identity returns nothing and probes nothing.
 *
 * Projects are found from the machine's list of OpenSpec projects, plus every
 * Git working tree of each one, so worktrees made by coding tools are covered
 * without anyone registering them.
 */
export async function listIncomingSpecUpdates(
  root: ResolvedOpenSpecRoot
): Promise<IncomingSpecUpdate[]> {
  if (root.specsStore) return [];
  const metadata = await readOptionalStoreMetadataState(root.path).catch(() => null);
  if (!metadata) return [];

  const self = canonical(root.path);
  const published = new Set((await directoryNames(root.archiveDir)).map(bareName));

  const checkouts = new Set<string>();
  for (const project of readKnownProjects()) {
    checkouts.add(canonical(project));
    for (const worktree of await gitWorktreePaths(project)) {
      checkouts.add(canonical(worktree));
    }
  }

  // One entry per change name: once a branch is merged, the same change sits
  // in several working trees. A finished copy wins over one still in progress.
  const byName = new Map<string, IncomingSpecUpdate>();
  for (const checkout of [...checkouts].sort()) {
    if (checkout === self) continue;
    if (readStorePointer(checkout).value !== metadata.id) continue;

    const changesDir = path.join(checkout, 'openspec', 'changes');
    const archiveDir = path.join(changesDir, 'archive');
    const candidates = [
      ...(await directoryNames(changesDir))
        .filter((entry) => entry !== 'archive')
        .map((entry) => ({ entry, parent: changesDir, state: 'active' as const })),
      ...(await directoryNames(archiveDir)).map((entry) => ({
        entry,
        parent: archiveDir,
        state: 'archived' as const,
      })),
    ];

    for (const { entry, parent, state } of candidates) {
      const name = bareName(entry);
      if (published.has(name)) continue;
      const specs = (await discoverSpecFiles(path.join(parent, entry, 'specs'))).map((spec) => spec.id);
      if (specs.length === 0) continue;
      const progress = await getTaskProgressForChange(parent, entry, checkout);
      const seen = byName.get(name);
      if (seen && (seen.state === 'archived' || state === 'active')) continue;
      byName.set(name, {
        name,
        from: checkout,
        state,
        completedTasks: progress.completed,
        totalTasks: progress.total,
        specs,
        publish: `openspec archive ${shellArg(name)} --from ${shellArg(checkout)}`,
      });
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Active changes planned in the store this project keeps its specs in. */
export async function listStoreChanges(root: ResolvedOpenSpecRoot): Promise<StoreChange[]> {
  if (!root.specsStore) return [];
  const changesDir = path.join(root.specsStore.path, 'openspec', 'changes');
  const changes: StoreChange[] = [];
  for (const name of await directoryNames(changesDir)) {
    if (name === 'archive') continue;
    const progress = await getTaskProgressForChange(changesDir, name, root.specsStore.path);
    changes.push({ name, completedTasks: progress.completed, totalTasks: progress.total });
  }
  return changes;
}
