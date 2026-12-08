/**
 * Pure read-only multi-location OpenSpec root discovery (`openspec roots`).
 *
 * Reuses `resolveOpenSpecRoot` for active-root resolution, `inspectOpenSpecRoot`
 * for root health, `collectSpecEntries` for spec summaries, and a single
 * `git worktree list --porcelain -z` call per Git repository for worktree
 * enumeration and deduplication. Never mutates repositories or Git state.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { FileSystemUtils } from '../utils/file-system.js';
import { getTaskProgressForChange } from '../utils/task-progress.js';
import { inspectOpenSpecRoot } from './openspec-root.js';
import { classifyOpenSpecDir, readProjectConfig, storePointerProblem } from './project-config.js';
import { collectSpecEntries, type ReferenceSpecEntry } from './references.js';
import {
  isRootSelectionError,
  resolveOpenSpecRoot,
  type ResolvedOpenSpecRoot,
  type RootResolutionOrigin,
} from './root-selection.js';
import { makeStoreDiagnostic, type StoreDiagnostic } from './store/errors.js';
import {
  isValidStoreId,
  listStoreRegistryEntries,
  readOptionalStoreMetadataState,
  readStoreRegistryState,
  type StoreRegistryEntry,
} from './store/foundation.js';
import { gitTopLevel, gitWorktrees, type GitWorktreeEntry } from './store/git.js';
import { getStoreRootForBackend } from './store/registry.js';

export type RootRelationship = 'current' | 'declared' | 'referenced' | 'available';

export interface DiscoveredChangeSummary {
  name: string;
  status: 'no-tasks' | 'in-progress' | 'complete';
  completed_tasks: number;
  total_tasks: number;
}

export type DiscoveredSpecSummary = ReferenceSpecEntry;

export interface DiscoveredWorktree {
  path: string;
  branch: string | null;
  current: boolean;
  healthy: boolean;
  changes?: DiscoveredChangeSummary[];
  status: StoreDiagnostic[];
}

export interface DiscoveredRootEntry {
  path: string;
  relationship: RootRelationship;
  store_id?: string;
  healthy: boolean;
  branch?: string | null;
  references?: string[];
  worktrees?: DiscoveredWorktree[];
  changes?: DiscoveredChangeSummary[];
  specs?: DiscoveredSpecSummary[];
  status: StoreDiagnostic[];
}

export interface RootsResolutionSummary {
  state: 'resolved' | 'unconfigured' | 'broken';
  origin: 'nearest' | RootResolutionOrigin;
  path?: string;
  store_id?: string;
  declared_from?: string;
}

export interface DiscoverRootsOptions {
  cwd?: string;
  includeChanges?: boolean;
  includeSpecs?: boolean;
  globalDataDir?: string;
}

export interface DiscoverRootsResult {
  resolution: RootsResolutionSummary;
  roots: DiscoveredRootEntry[];
  status: StoreDiagnostic[];
}

const RELATIONSHIP_RANK: Record<RootRelationship, number> = {
  current: 0,
  declared: 1,
  referenced: 2,
  available: 3,
};

const MAX_SPECS_PER_ROOT = 200;

function canonicalOrResolved(targetPath: string): string {
  try {
    return FileSystemUtils.canonicalizeExistingPath(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function isPathWithin(baseDir: string, candidatePath: string): boolean {
  const rel = path.relative(baseDir, candidatePath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

async function collectActiveChanges(rootPath: string): Promise<DiscoveredChangeSummary[]> {
  const changesDir = path.join(rootPath, 'openspec', 'changes');
  let entries;
  try {
    entries = await fs.readdir(changesDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const activeDirs = entries
    .filter((entry) => entry.isDirectory() && entry.name !== 'archive' && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  return Promise.all(
    activeDirs.map(async (name): Promise<DiscoveredChangeSummary> => {
      const progress = await getTaskProgressForChange(changesDir, name, rootPath).catch(() => ({
        total: 0,
        completed: 0,
      }));
      const status: DiscoveredChangeSummary['status'] =
        progress.total === 0
          ? 'no-tasks'
          : progress.completed === progress.total
            ? 'complete'
            : 'in-progress';
      return {
        name,
        status,
        completed_tasks: progress.completed,
        total_tasks: progress.total,
      };
    })
  );
}

interface PathInspectionResult {
  healthy: boolean;
  references: string[];
  status: StoreDiagnostic[];
}

async function inspectPathHealth(
  rootPath: string,
  registeredStoreId?: string
): Promise<PathInspectionResult> {
  const status: StoreDiagnostic[] = [];
  let metadataBroken = false;

  try {
    const metadata = await readOptionalStoreMetadataState(rootPath);
    if (metadata && registeredStoreId && metadata.id !== registeredStoreId) {
      metadataBroken = true;
      status.push(
        makeStoreDiagnostic(
          'error',
          'store_metadata_id_mismatch',
          `Store metadata id '${metadata.id}' does not match registered id '${registeredStoreId}'.`,
          { target: 'store.metadata', fix: `Run openspec store doctor ${registeredStoreId}.` }
        )
      );
    }
  } catch (error) {
    metadataBroken = true;
    status.push(
      makeStoreDiagnostic(
        'error',
        'invalid_store_metadata',
        error instanceof Error ? error.message : String(error),
        {
          target: 'store.metadata',
          fix: registeredStoreId
            ? `Run openspec store doctor ${registeredStoreId}.`
            : `Repair .openspec-store/store.yaml under ${rootPath}.`,
        }
      )
    );
  }

  const rootInspection = await inspectOpenSpecRoot(rootPath);
  const { hasPlanningShape, pointer } =
    rootInspection.present === true
      ? classifyOpenSpecDir(rootPath)
      : { hasPlanningShape: false, pointer: { filePath: null } };

  const healthyLegacyRoot =
    hasPlanningShape &&
    rootInspection.present === true &&
    rootInspection.diagnostics.length > 0 &&
    rootInspection.diagnostics.every((d) => d.code === 'openspec_config_missing');

  if (!healthyLegacyRoot) {
    status.push(...rootInspection.diagnostics);
  }

  let isPointerOnly = false;
  if (
    rootInspection.healthy &&
    !hasPlanningShape &&
    pointer.filePath !== null &&
    (pointer.value !== undefined || pointer.malformed !== undefined)
  ) {
    isPointerOnly = true;
    status.push(
      pointer.malformed
        ? makeStoreDiagnostic(
            'error',
            'invalid_store_pointer',
            `Directory declares a malformed store: pointer (${storePointerProblem(pointer.malformed)}) in ${pointer.filePath}.`,
            { target: 'store.pointer' }
          )
        : makeStoreDiagnostic(
            'error',
            'store_root_pointer_declared',
            `Directory is a config-only store pointer (${pointer.filePath} declares store '${pointer.value}'), not an OpenSpec root.`,
            { target: 'store.pointer' }
          )
    );
  }

  const healthy = (rootInspection.healthy || healthyLegacyRoot) && !metadataBroken && !isPointerOnly;
  const references = healthy
    ? (readProjectConfig(rootPath)?.references ?? []).map((entry) => entry.id)
    : [];

  return { healthy, references, status };
}

interface RootGroup {
  key: string;
  primaryPath: string;
  relationship: RootRelationship;
  storeId?: string;
  worktrees: GitWorktreeEntry[];
}

function upgradeRelationship(
  current: RootRelationship,
  incoming: RootRelationship
): RootRelationship {
  return RELATIONSHIP_RANK[incoming] < RELATIONSHIP_RANK[current] ? incoming : current;
}

export async function discoverRoots(
  options: DiscoverRootsOptions = {}
): Promise<DiscoverRootsResult> {
  const cwd = canonicalOrResolved(options.cwd ?? process.cwd());
  const topStatus: StoreDiagnostic[] = [];
  const includeChanges = options.includeChanges === true;
  const includeSpecs = options.includeSpecs === true;

  // One worktree-list cache per path so each Git repository spawns git at most once.
  const worktreesCache = new Map<string, Promise<GitWorktreeEntry[]>>();
  const getWorktreesCached = (dirPath: string): Promise<GitWorktreeEntry[]> => {
    const existing = worktreesCache.get(dirPath);
    if (existing) return existing;
    const promise = gitWorktrees(dirPath);
    worktreesCache.set(dirPath, promise);
    return promise;
  };
  const groupKeyFor = (rootPath: string, worktrees: GitWorktreeEntry[]): string =>
    worktrees.length > 0 ? `git:${worktrees[0].path}` : `path:${rootPath}`;

  // 1. Reuse the canonical root resolver so `resolution` can never drift from CLI commands.
  let resolvedActive: ResolvedOpenSpecRoot | null = null;
  let resolution: RootsResolutionSummary;
  try {
    resolvedActive = await resolveOpenSpecRoot({
      startPath: cwd,
      allowImplicitRoot: false,
      ...(options.globalDataDir ? { globalDataDir: options.globalDataDir } : {}),
    });
    resolution = {
      state: 'resolved',
      origin: resolvedActive.source === 'implicit' ? 'none' : resolvedActive.source,
      path: resolvedActive.path,
      ...(resolvedActive.storeId ? { store_id: resolvedActive.storeId } : {}),
      ...(resolvedActive.declaredFrom ? { declared_from: resolvedActive.declaredFrom } : {}),
    };
  } catch (error) {
    if (isRootSelectionError(error)) {
      resolution = error.resolution ?? { state: 'broken', origin: 'none' };
      if (resolution.state === 'broken') {
        topStatus.push(error.diagnostic);
      }
    } else {
      throw error;
    }
  }

  // 2. Read local store registry (degrade cleanly if corrupt).
  let registryEntries: StoreRegistryEntry[] = [];
  let registryUnreadable = false;
  try {
    const registry = await readStoreRegistryState(
      options.globalDataDir ? { globalDataDir: options.globalDataDir } : {}
    );
    registryEntries = registry ? listStoreRegistryEntries(registry) : [];
  } catch (error) {
    registryUnreadable = true;
    if (!topStatus.some((diag) => diag.code === 'invalid_store_registry')) {
      topStatus.push(
        makeStoreDiagnostic(
          'error',
          'invalid_store_registry',
          `Store registry is unreadable: ${error instanceof Error ? error.message : String(error)}`,
          {
            target: 'store.registry',
            fix: 'Run openspec store doctor to inspect or repair the local registry.',
          }
        )
      );
    }
  }

  // 3. Collect and deduplicate root groups by main worktree path (Git) or canonical path.
  const groups = new Map<string, RootGroup>();
  const addGroup = (
    rootPath: string,
    worktrees: GitWorktreeEntry[],
    relationship: RootRelationship,
    storeId?: string,
    preferPath = false
  ): RootGroup => {
    const key = groupKeyFor(rootPath, worktrees);
    const existing = groups.get(key);
    if (existing) {
      existing.relationship = upgradeRelationship(existing.relationship, relationship);
      if (storeId && !existing.storeId) existing.storeId = storeId;
      if (preferPath) existing.primaryPath = rootPath;
      if (existing.worktrees.length === 0 && worktrees.length > 0) existing.worktrees = worktrees;
      return existing;
    }
    const created: RootGroup = {
      key,
      primaryPath: rootPath,
      relationship,
      ...(storeId ? { storeId } : {}),
      worktrees,
    };
    groups.set(key, created);
    return created;
  };

  // Pre-probe registered stores once (1 git worktree call per Git store).
  const registryIndex = await Promise.all(
    registryEntries.map(async (entry) => {
      const rootPath = canonicalOrResolved(getStoreRootForBackend(entry.backend));
      const worktrees = await getWorktreesCached(rootPath);
      return { entry, rootPath, worktrees, key: groupKeyFor(rootPath, worktrees) };
    })
  );
  const registryById = new Map(registryIndex.map((item) => [item.entry.id, item]));
  const registryByKey = new Map(registryIndex.map((item) => [item.key, item]));

  // Active resolved root (current or declared/global_default).
  let activeGroupKey: string | null = null;
  if (resolvedActive) {
    const activeWorktrees = await getWorktreesCached(resolvedActive.path);
    const activeKey = groupKeyFor(resolvedActive.path, activeWorktrees);
    activeGroupKey = activeKey;
    const matchedReg = registryByKey.get(activeKey);
    const storeId = resolvedActive.storeId ?? matchedReg?.entry.id;
    if (storeId && !resolution.store_id) {
      resolution.store_id = storeId;
    }
    const rel: RootRelationship =
      resolvedActive.source === 'nearest' ? 'current' : 'declared';
    addGroup(resolvedActive.path, activeWorktrees, rel, storeId, true);
  } else {
    // If cwd is inside a Git repo with no openspec/ on this branch, check sibling worktrees.
    const cwdTop = await gitTopLevel(cwd);
    if (cwdTop) {
      const siblingWts = await getWorktreesCached(cwdTop);
      for (const wt of siblingWts) {
        if (wt.isBare || wt.path === cwdTop) continue;
        const wtHealth = await inspectOpenSpecRoot(wt.path);
        const { hasPlanningShape, pointer } =
          wtHealth.present === true
            ? classifyOpenSpecDir(wt.path)
            : { hasPlanningShape: false, pointer: { filePath: null } };
        if (
          !wtHealth.healthy &&
          !(hasPlanningShape && wtHealth.diagnostics.every((d) => d.code === 'openspec_config_missing'))
        ) {
          continue;
        }
        if (!hasPlanningShape && (pointer.value !== undefined || pointer.malformed)) continue;
        const matchedReg = registryByKey.get(groupKeyFor(wt.path, siblingWts));
        addGroup(wt.path, siblingWts, 'available', matchedReg?.entry.id, false);
      }
    }
  }

  // One-level `references:` from the active resolved root.
  const referencedOrder: string[] = [];
  if (resolvedActive) {
    for (const ref of readProjectConfig(resolvedActive.path)?.references ?? []) {
      if (!isValidStoreId(ref.id)) {
        topStatus.push(
          makeStoreDiagnostic(
            'warning',
            'reference_invalid_id',
            `Reference '${ref.id}' in ${resolvedActive.path} is not a valid store id.`,
            { target: 'references', fix: 'Use kebab-case store ids in the references list.' }
          )
        );
        continue;
      }
      if (resolution.store_id === ref.id || registryUnreadable) continue;
      const regItem = registryById.get(ref.id);
      if (!regItem) {
        topStatus.push(
          makeStoreDiagnostic(
            'warning',
            'reference_unresolved',
            `Referenced store '${ref.id}' is not registered on this machine.`,
            { target: 'references', fix: `Run openspec store register <path> --id ${ref.id}.` }
          )
        );
        continue;
      }
      if (regItem.key === activeGroupKey) continue; // Self-reference (same path or linked worktree)
      referencedOrder.push(ref.id);
      addGroup(regItem.rootPath, regItem.worktrees, 'referenced', ref.id, false);
    }
  }

  // Remaining locally registered stores as `available`.
  for (const regItem of registryIndex) {
    addGroup(regItem.rootPath, regItem.worktrees, 'available', regItem.entry.id, false);
  }

  // 4. Inspect each deduplicated root group once (single pass, no redundant work).
  const inspectedRoots = await Promise.all(
    Array.from(groups.values()).map(async (group): Promise<DiscoveredRootEntry> => {
      const primaryHealth = await inspectPathHealth(group.primaryPath, group.storeId);
      const nonBareWorktrees = group.worktrees.filter((wt) => !wt.isBare);
      const isRepo = nonBareWorktrees.length > 0;
      const primaryWt = nonBareWorktrees.find((wt) => wt.path === group.primaryPath);

      let worktrees: DiscoveredWorktree[] | undefined;
      if (nonBareWorktrees.length > 1) {
        worktrees = await Promise.all(
          nonBareWorktrees.map(async (wt): Promise<DiscoveredWorktree> => {
            const wtHealth =
              wt.path === group.primaryPath
                ? primaryHealth
                : await inspectPathHealth(wt.path, group.storeId);
            const wtChanges =
              includeChanges && wtHealth.healthy
                ? await collectActiveChanges(wt.path)
                : undefined;
            return {
              path: wt.path,
              branch: wt.branch,
              current: isPathWithin(wt.path, cwd),
              healthy: wtHealth.healthy,
              ...(wtChanges !== undefined ? { changes: wtChanges } : {}),
              status: wtHealth.status,
            };
          })
        );
      }

      const rootStatus = [...primaryHealth.status];
      const changes =
        includeChanges && !worktrees && primaryHealth.healthy
          ? await collectActiveChanges(group.primaryPath)
          : undefined;

      let specs: DiscoveredSpecSummary[] | undefined;
      if (includeSpecs && primaryHealth.healthy) {
        const allSpecs = await collectSpecEntries(group.primaryPath);
        specs = allSpecs.slice(0, MAX_SPECS_PER_ROOT);
        if (allSpecs.length > MAX_SPECS_PER_ROOT) {
          rootStatus.push(
            makeStoreDiagnostic(
              'info',
              'roots_specs_truncated',
              `Spec summary list truncated (${specs.length} of ${allSpecs.length} specs shown).`,
              {
                target: 'openspec.specs',
                fix: `List all specs directly: openspec list --specs --root ${group.primaryPath}`,
              }
            )
          );
        }
      }

      return {
        path: group.primaryPath,
        relationship: group.relationship,
        ...(group.storeId ? { store_id: group.storeId } : {}),
        healthy: primaryHealth.healthy,
        ...(isRepo ? { branch: primaryWt?.branch ?? null } : {}),
        ...(primaryHealth.references.length > 0 ? { references: primaryHealth.references } : {}),
        ...(worktrees ? { worktrees } : {}),
        ...(changes !== undefined ? { changes } : {}),
        ...(specs !== undefined ? { specs } : {}),
        status: rootStatus,
      };
    })
  );

  // 5. Sort by relevance: current -> declared -> referenced (declared order) -> available.
  inspectedRoots.sort((left, right) => {
    const rankDiff = RELATIONSHIP_RANK[left.relationship] - RELATIONSHIP_RANK[right.relationship];
    if (rankDiff !== 0) return rankDiff;
    if (left.relationship === 'referenced') {
      const leftIdx = left.store_id ? referencedOrder.indexOf(left.store_id) : -1;
      const rightIdx = right.store_id ? referencedOrder.indexOf(right.store_id) : -1;
      if (leftIdx !== -1 && rightIdx !== -1 && leftIdx !== rightIdx) {
        return leftIdx - rightIdx;
      }
    }
    return (left.store_id ?? left.path).localeCompare(right.store_id ?? right.path);
  });

  return {
    resolution,
    roots: inspectedRoots,
    status: topStatus,
  };
}
