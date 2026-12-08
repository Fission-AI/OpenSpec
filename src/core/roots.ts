/**
 * Pure read-only multi-location OpenSpec root discovery (`openspec roots`).
 *
 * Discovers OpenSpec roots across the current directory, declared `store:` /
 * `references:` links, locally registered stores, and Git worktrees — without
 * ever mutating repositories, writing metadata, or invoking Git write commands.
 */
import * as fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import * as path from 'node:path';

import { FileSystemUtils } from '../utils/file-system.js';
import { getSpecIds } from '../utils/item-discovery.js';
import { getTaskProgressForChange } from '../utils/task-progress.js';
import { getGlobalConfig } from './global-config.js';
import { inspectOpenSpecRoot } from './openspec-root.js';
import { classifyOpenSpecDir, readProjectConfig, storePointerProblem } from './project-config.js';
import { extractFirstPurposeLine, sanitizeInline } from './references.js';
import { findQualifyingRootSync } from './root-selection.js';
import { makeStoreDiagnostic, type StoreDiagnostic } from './store/errors.js';
import {
  isValidStoreId,
  listStoreRegistryEntries,
  readOptionalStoreMetadataState,
  readStoreRegistryState,
  type StoreRegistryEntry,
} from './store/foundation.js';
import {
  gitCommonDir,
  gitCurrentBranch,
  gitIsLinkedWorktree,
  gitTopLevel,
  gitWorktrees,
  isGitRepositoryAtRoot,
  type GitWorktreeEntry,
} from './store/git.js';
import { getStoreRootForBackend } from './store/registry.js';

export type RootRelationship = 'current' | 'declared' | 'referenced' | 'available';
export type RootIdentityKind = 'committed' | 'local_alias' | 'unregistered';

export interface DiscoveredChangeSummary {
  name: string;
  status: 'no-tasks' | 'in-progress' | 'complete';
  completed_tasks: number;
  total_tasks: number;
  last_modified: string;
}

export interface DiscoveredSpecSummary {
  id: string;
  summary: string;
}

export interface DiscoveredWorktree {
  path: string;
  branch: string | null;
  is_main: boolean;
  is_current: boolean;
  accessible: boolean;
  writable: boolean;
  healthy: boolean;
  changes?: DiscoveredChangeSummary[];
  status: StoreDiagnostic[];
}

export interface DiscoveredRootEntry {
  path: string;
  relationship: RootRelationship;
  store_id?: string;
  identity: RootIdentityKind;
  accessible: boolean;
  writable: boolean;
  healthy: boolean;
  references: string[];
  git: {
    is_repository: boolean;
    branch: string | null;
    is_linked_worktree: boolean;
    worktree_count: number;
  };
  worktrees?: DiscoveredWorktree[];
  changes?: DiscoveredChangeSummary[];
  specs?: DiscoveredSpecSummary[];
  status: StoreDiagnostic[];
}

export interface RootsResolutionSummary {
  state: 'resolved' | 'unconfigured' | 'broken';
  origin: 'nearest' | 'declared' | 'global_default' | 'none' | 'registry';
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
  cwd: string;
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

async function probeDirectoryAccess(dirPath: string): Promise<{
  accessible: boolean;
  writable: boolean;
  notDirectory?: boolean;
}> {
  try {
    const stat = await fs.stat(dirPath);
    if (!stat.isDirectory()) {
      return { accessible: false, writable: false, notDirectory: true };
    }
  } catch {
    return { accessible: false, writable: false };
  }

  let writable = false;
  try {
    await fs.access(dirPath, fsConstants.W_OK);
    writable = true;
  } catch {
    writable = false;
  }

  return { accessible: true, writable };
}

async function getLatestMtime(dirPath: string): Promise<Date> {
  let latest: Date | null = null;

  async function walk(currentDir: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      try {
        if (entry.isDirectory()) {
          await walk(fullPath);
        } else {
          const stat = await fs.stat(fullPath);
          if (latest === null || stat.mtime > latest) {
            latest = stat.mtime;
          }
        }
      } catch {
        // Ignore transient/broken symlinks during read-only discovery.
      }
    }
  }

  await walk(dirPath);
  if (latest !== null) return latest;

  try {
    return (await fs.stat(dirPath)).mtime;
  } catch {
    return new Date(0);
  }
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

  const results = await Promise.all(
    activeDirs.map(async (name): Promise<DiscoveredChangeSummary> => {
      const changePath = path.join(changesDir, name);
      const [progress, lastModified] = await Promise.all([
        getTaskProgressForChange(changesDir, name, rootPath).catch(() => ({ total: 0, completed: 0 })),
        getLatestMtime(changePath),
      ]);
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
        last_modified: lastModified.toISOString(),
      };
    })
  );

  return results;
}

async function collectSpecSummaries(
  rootPath: string
): Promise<{ specs: DiscoveredSpecSummary[]; truncatedTotal?: number }> {
  let specIds: string[];
  try {
    specIds = await getSpecIds(rootPath);
  } catch {
    return { specs: [] };
  }

  const truncatedTotal = specIds.length > MAX_SPECS_PER_ROOT ? specIds.length : undefined;
  const boundedIds = specIds.slice(0, MAX_SPECS_PER_ROOT);

  const specs = await Promise.all(
    boundedIds.map(async (specId): Promise<DiscoveredSpecSummary> => {
      let summary = '';
      try {
        const content = await fs.readFile(
          path.join(rootPath, 'openspec', 'specs', specId, 'spec.md'),
          'utf-8'
        );
        summary = sanitizeInline(extractFirstPurposeLine(content));
      } catch {
        // Keep empty summary if spec.md is unreadable.
      }
      return { id: specId, summary };
    })
  );

  return { specs, ...(truncatedTotal !== undefined ? { truncatedTotal } : {}) };
}

interface SinglePathHealth {
  accessible: boolean;
  writable: boolean;
  healthy: boolean;
  identity: RootIdentityKind;
  references: string[];
  status: StoreDiagnostic[];
}

async function inspectSingleRootPath(
  rootPath: string,
  registeredStoreId?: string
): Promise<SinglePathHealth> {
  const access = await probeDirectoryAccess(rootPath);
  const status: StoreDiagnostic[] = [];

  if (!access.accessible) {
    status.push(
      makeStoreDiagnostic(
        'error',
        access.notDirectory ? 'root_not_directory' : 'root_missing',
        access.notDirectory
          ? `Root path is not a directory: ${rootPath}.`
          : `Root path does not exist or is not accessible: ${rootPath}.`,
        {
          target: 'openspec.root',
          ...(registeredStoreId
            ? { fix: `Run openspec store doctor ${registeredStoreId} or openspec store unregister ${registeredStoreId}.` }
            : {}),
        }
      )
    );
    return {
      accessible: false,
      writable: false,
      healthy: false,
      identity: registeredStoreId ? 'local_alias' : 'unregistered',
      references: [],
      status,
    };
  }

  let identity: RootIdentityKind = registeredStoreId ? 'local_alias' : 'unregistered';
  let metadataBroken = false;
  try {
    const metadata = await readOptionalStoreMetadataState(rootPath);
    if (metadata) {
      if (registeredStoreId && metadata.id !== registeredStoreId) {
        metadataBroken = true;
        status.push(
          makeStoreDiagnostic(
            'error',
            'store_metadata_id_mismatch',
            `Store metadata id '${metadata.id}' does not match registered id '${registeredStoreId}'.`,
            {
              target: 'store.metadata',
              fix: `Run openspec store doctor ${registeredStoreId}.`,
            }
          )
        );
      } else {
        identity = 'committed';
      }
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
  status.push(...rootInspection.diagnostics);

  let isPointerOnly = false;
  if (rootInspection.healthy) {
    const { hasPlanningShape, pointer } = classifyOpenSpecDir(rootPath);
    if (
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
  }

  const healthy = rootInspection.healthy && !metadataBroken && !isPointerOnly;
  const projectConfig = healthy ? readProjectConfig(rootPath) : null;
  const references = (projectConfig?.references ?? []).map((entry) => entry.id);

  return {
    accessible: true,
    writable: access.writable,
    healthy,
    identity,
    references,
    status,
  };
}

interface CandidateGroup {
  key: string;
  primaryPath: string;
  relationship: RootRelationship;
  storeId?: string;
  gitCommonDir: string | null;
}

function upgradeRelationship(current: RootRelationship, incoming: RootRelationship): RootRelationship {
  return RELATIONSHIP_RANK[incoming] < RELATIONSHIP_RANK[current] ? incoming : current;
}

export async function discoverRoots(
  options: DiscoverRootsOptions = {}
): Promise<DiscoverRootsResult> {
  const cwd = canonicalOrResolved(options.cwd ?? process.cwd());
  const topStatus: StoreDiagnostic[] = [];
  const includeChanges = options.includeChanges === true;
  const includeSpecs = options.includeSpecs === true;

  // 1. Read local store registry (degrade cleanly if corrupt).
  let registryEntries: StoreRegistryEntry[] = [];
  let registryUnreadable = false;
  try {
    const registry = await readStoreRegistryState(
      options.globalDataDir ? { globalDataDir: options.globalDataDir } : {}
    );
    registryEntries = registry ? listStoreRegistryEntries(registry) : [];
  } catch (error) {
    registryUnreadable = true;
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

  // Precompute canonical paths and gitCommonDir for registered stores once.
  const registryIndex = await Promise.all(
    registryEntries.map(async (entry) => {
      const rootPath = canonicalOrResolved(getStoreRootForBackend(entry.backend));
      const commonDir = await gitCommonDir(rootPath);
      return { entry, rootPath, commonDir };
    })
  );

  const registryById = new Map(registryIndex.map((item) => [item.entry.id, item]));
  const findRegistryMatch = (
    targetPath: string,
    commonDir: string | null
  ): (typeof registryIndex)[number] | undefined => {
    const byPath = registryIndex.find((item) => item.rootPath === targetPath);
    if (byPath) return byPath;
    if (commonDir) {
      return registryIndex.find((item) => item.commonDir !== null && item.commonDir === commonDir);
    }
    return undefined;
  };

  // Candidate groups deduplicated by gitCommonDir (for Git repos) or canonical path.
  const groups = new Map<string, CandidateGroup>();
  const registerGroup = (
    rootPath: string,
    commonDir: string | null,
    relationship: RootRelationship,
    storeId?: string,
    preferPath = false
  ): CandidateGroup => {
    const key = commonDir ? `git:${commonDir}` : `path:${rootPath}`;
    const existing = groups.get(key);
    if (existing) {
      existing.relationship = upgradeRelationship(existing.relationship, relationship);
      if (storeId && !existing.storeId) {
        existing.storeId = storeId;
      }
      if (preferPath) {
        existing.primaryPath = rootPath;
      }
      return existing;
    }
    const created: CandidateGroup = {
      key,
      primaryPath: rootPath,
      relationship,
      ...(storeId ? { storeId } : {}),
      gitCommonDir: commonDir,
    };
    groups.set(key, created);
    return created;
  };

  // 2. Probe cwd resolution (without throwing).
  let resolution: RootsResolutionSummary = { state: 'unconfigured', origin: 'none' };
  let activeRootPath: string | null = null;
  let activeStoreId: string | undefined;
  let activeGitCommonDir: string | null = null;

  const nearestCandidate = findQualifyingRootSync(cwd);
  if (nearestCandidate) {
    const canonicalNearest = canonicalOrResolved(nearestCandidate);
    const { hasPlanningShape, pointer } = classifyOpenSpecDir(canonicalNearest);

    if (!hasPlanningShape && pointer.malformed) {
      resolution = {
        state: 'broken',
        origin: 'declared',
        declared_from: canonicalNearest,
      };
      topStatus.push(
        makeStoreDiagnostic(
          'error',
          'invalid_store_pointer',
          `Declared in ${pointer.filePath}: invalid store declaration (${storePointerProblem(pointer.malformed)}).`,
          {
            target: 'store.pointer',
            fix: `Fix or remove the store: line in ${pointer.filePath}.`,
          }
        )
      );
    } else if (!hasPlanningShape && pointer.value !== undefined) {
      const declaredId = pointer.value;
      if (registryUnreadable) {
        resolution = {
          state: 'broken',
          origin: 'registry',
          store_id: declaredId,
          declared_from: canonicalNearest,
        };
      } else if (!isValidStoreId(declaredId)) {
        resolution = {
          state: 'broken',
          origin: 'declared',
          store_id: declaredId,
          declared_from: canonicalNearest,
        };
        topStatus.push(
          makeStoreDiagnostic(
            'error',
            'invalid_store_id',
            `Declared in ${pointer.filePath}: '${declaredId}' is not a valid store id.`,
            {
              target: 'store.id',
              fix: `Fix the store: id in ${pointer.filePath}.`,
            }
          )
        );
      } else {
        const regItem = registryById.get(declaredId);
        if (!regItem) {
          resolution = {
            state: 'broken',
            origin: 'declared',
            store_id: declaredId,
            declared_from: canonicalNearest,
          };
          topStatus.push(
            makeStoreDiagnostic(
              'error',
              'unknown_store',
              `Declared in ${pointer.filePath}: store '${declaredId}' is not registered on this machine.`,
              {
                target: 'store.id',
                fix: `Run openspec store register <path> --id ${declaredId}.`,
              }
            )
          );
        } else {
          registerGroup(regItem.rootPath, regItem.commonDir, 'declared', declaredId, true);
          const health = await inspectSingleRootPath(regItem.rootPath, declaredId);
          if (health.healthy) {
            resolution = {
              state: 'resolved',
              origin: 'declared',
              path: regItem.rootPath,
              store_id: declaredId,
              declared_from: canonicalNearest,
            };
            activeRootPath = regItem.rootPath;
            activeStoreId = declaredId;
            activeGitCommonDir = regItem.commonDir;
          } else {
            resolution = {
              state: 'broken',
              origin: 'declared',
              path: regItem.rootPath,
              store_id: declaredId,
              declared_from: canonicalNearest,
            };
            topStatus.push(...health.status);
          }
        }
      }
    } else {
      // Local planning root (real root, or minimal config-only root without store: pointer).
      const commonDir = await gitCommonDir(canonicalNearest);
      const regMatch = findRegistryMatch(canonicalNearest, commonDir);
      registerGroup(canonicalNearest, commonDir, 'current', regMatch?.entry.id, true);
      resolution = {
        state: 'resolved',
        origin: 'nearest',
        path: canonicalNearest,
        ...(regMatch ? { store_id: regMatch.entry.id } : {}),
      };
      activeRootPath = canonicalNearest;
      activeStoreId = regMatch?.entry.id;
      activeGitCommonDir = commonDir;
    }
  } else {
    // Check global defaultStore fallback.
    const defaultStore = getGlobalConfig().defaultStore;
    if (defaultStore) {
      if (registryUnreadable) {
        resolution = { state: 'broken', origin: 'registry', store_id: defaultStore };
      } else {
        const regItem = registryById.get(defaultStore);
        if (!regItem) {
          resolution = { state: 'broken', origin: 'global_default', store_id: defaultStore };
          topStatus.push(
            makeStoreDiagnostic(
              'error',
              'unknown_store',
              `Global defaultStore '${defaultStore}' is not registered on this machine.`,
              {
                target: 'store.id',
                fix: `Register '${defaultStore}' or run openspec config unset defaultStore.`,
              }
            )
          );
        } else {
          registerGroup(regItem.rootPath, regItem.commonDir, 'declared', defaultStore, true);
          const health = await inspectSingleRootPath(regItem.rootPath, defaultStore);
          if (health.healthy) {
            resolution = {
              state: 'resolved',
              origin: 'global_default',
              path: regItem.rootPath,
              store_id: defaultStore,
            };
            activeRootPath = regItem.rootPath;
            activeStoreId = defaultStore;
            activeGitCommonDir = regItem.commonDir;
          } else {
            resolution = {
              state: 'broken',
              origin: 'global_default',
              path: regItem.rootPath,
              store_id: defaultStore,
            };
            topStatus.push(...health.status);
          }
        }
      }
    } else if (registryUnreadable) {
      resolution = { state: 'broken', origin: 'registry' };
    }
  }

  // If cwd is inside a Git repo whose current worktree has NO openspec/, check
  // whether a sibling worktree of the same repo contains an OpenSpec root.
  if (!nearestCandidate) {
    const cwdTopLevel = await gitTopLevel(cwd);
    if (cwdTopLevel) {
      const siblingWorktrees = await gitWorktrees(cwdTopLevel);
      for (const wt of siblingWorktrees) {
        if (wt.isBare || wt.path === cwdTopLevel) continue;
        const wtInspection = await inspectOpenSpecRoot(wt.path);
        if (!wtInspection.healthy) continue;
        const { hasPlanningShape, pointer } = classifyOpenSpecDir(wt.path);
        if (!hasPlanningShape && (pointer.value !== undefined || pointer.malformed)) continue;
        const commonDir = await gitCommonDir(wt.path);
        const regMatch = findRegistryMatch(wt.path, commonDir);
        registerGroup(wt.path, commonDir, 'available', regMatch?.entry.id, false);
      }
    }
  }

  // 3. Follow one-level `references:` from the active resolved root.
  const referencedIdsOrder: string[] = [];
  if (activeRootPath) {
    const activeConfig = readProjectConfig(activeRootPath);
    for (const ref of activeConfig?.references ?? []) {
      if (!isValidStoreId(ref.id)) {
        topStatus.push(
          makeStoreDiagnostic(
            'warning',
            'reference_invalid_id',
            `Reference '${ref.id}' in ${activeRootPath} is not a valid store id.`,
            {
              target: 'references',
              fix: 'Use kebab-case store ids in the references list.',
            }
          )
        );
        continue;
      }
      if (activeStoreId === ref.id) {
        continue; // Self-reference
      }
      if (registryUnreadable) {
        continue;
      }
      const regItem = registryById.get(ref.id);
      if (!regItem) {
        topStatus.push(
          makeStoreDiagnostic(
            'warning',
            'reference_unresolved',
            `Referenced store '${ref.id}' is not registered on this machine.`,
            {
              target: 'references',
              fix: `Run openspec store register <path> --id ${ref.id}.`,
            }
          )
        );
        continue;
      }
      if (
        regItem.rootPath === activeRootPath ||
        (activeGitCommonDir !== null &&
          regItem.commonDir !== null &&
          regItem.commonDir === activeGitCommonDir)
      ) {
        continue; // Self-reference by path or linked worktree
      }
      referencedIdsOrder.push(ref.id);
      registerGroup(regItem.rootPath, regItem.commonDir, 'referenced', ref.id, false);
    }
  }

  // 4. Add all remaining registered stores as `available`.
  for (const regItem of registryIndex) {
    registerGroup(regItem.rootPath, regItem.commonDir, 'available', regItem.entry.id, false);
  }

  // 5. Inspect each deduplicated root group (including Git worktrees, optional changes/specs).
  const inspectedRoots = await Promise.all(
    Array.from(groups.values()).map(async (group): Promise<DiscoveredRootEntry> => {
      const primaryHealth = await inspectSingleRootPath(group.primaryPath, group.storeId);
      const isRepo = primaryHealth.accessible
        ? await isGitRepositoryAtRoot(group.primaryPath)
        : false;
      const [branch, isLinkedWorktree, rawWorktrees] = isRepo
        ? await Promise.all([
            gitCurrentBranch(group.primaryPath),
            gitIsLinkedWorktree(group.primaryPath),
            gitWorktrees(group.primaryPath),
          ])
        : [null, false, [] as GitWorktreeEntry[]];

      const nonBareWorktrees = rawWorktrees.filter((wt) => !wt.isBare);
      let worktrees: DiscoveredWorktree[] | undefined;

      if (isRepo && nonBareWorktrees.length > 0) {
        worktrees = await Promise.all(
          nonBareWorktrees.map(async (wt): Promise<DiscoveredWorktree> => {
            const wtHealth =
              wt.path === group.primaryPath
                ? primaryHealth
                : await inspectSingleRootPath(wt.path, group.storeId);
            const wtChanges =
              includeChanges && wtHealth.healthy
                ? await collectActiveChanges(wt.path)
                : undefined;
            return {
              path: wt.path,
              branch: wt.branch,
              is_main: wt.isMain,
              is_current: isPathWithin(wt.path, cwd),
              accessible: wtHealth.accessible,
              writable: wtHealth.writable,
              healthy: wtHealth.healthy,
              ...(wtChanges !== undefined ? { changes: wtChanges } : {}),
              status: wtHealth.status,
            };
          })
        );
      }

      const rootStatus = [...primaryHealth.status];

      let changes: DiscoveredChangeSummary[] | undefined;
      if (includeChanges && primaryHealth.healthy) {
        const matchingWt = worktrees?.find((wt) => wt.path === group.primaryPath);
        changes =
          matchingWt?.changes !== undefined
            ? matchingWt.changes
            : await collectActiveChanges(group.primaryPath);
      }

      let specs: DiscoveredSpecSummary[] | undefined;
      if (includeSpecs && primaryHealth.healthy) {
        const collected = await collectSpecSummaries(group.primaryPath);
        specs = collected.specs;
        if (collected.truncatedTotal !== undefined) {
          rootStatus.push(
            makeStoreDiagnostic(
              'info',
              'roots_specs_truncated',
              `Spec summary list truncated (${collected.specs.length} of ${collected.truncatedTotal} specs shown).`,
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
        identity: primaryHealth.identity,
        accessible: primaryHealth.accessible,
        writable: primaryHealth.writable,
        healthy: primaryHealth.healthy,
        references: primaryHealth.references,
        git: {
          is_repository: isRepo,
          branch,
          is_linked_worktree: isLinkedWorktree,
          worktree_count: nonBareWorktrees.length,
        },
        ...(worktrees ? { worktrees } : {}),
        ...(changes !== undefined ? { changes } : {}),
        ...(specs !== undefined ? { specs } : {}),
        status: rootStatus,
      };
    })
  );

  // 6. Deterministic sort by relevance: current -> declared -> referenced (declared order) -> available (id/path).
  inspectedRoots.sort((left, right) => {
    const rankDiff = RELATIONSHIP_RANK[left.relationship] - RELATIONSHIP_RANK[right.relationship];
    if (rankDiff !== 0) return rankDiff;
    if (left.relationship === 'referenced') {
      const leftIdx = left.store_id ? referencedIdsOrder.indexOf(left.store_id) : -1;
      const rightIdx = right.store_id ? referencedIdsOrder.indexOf(right.store_id) : -1;
      if (leftIdx !== -1 && rightIdx !== -1 && leftIdx !== rightIdx) {
        return leftIdx - rightIdx;
      }
    }
    const leftKey = left.store_id ?? left.path;
    const rightKey = right.store_id ?? right.path;
    return leftKey.localeCompare(rightKey);
  });

  return {
    cwd,
    resolution,
    roots: inspectedRoots,
    status: topStatus,
  };
}
