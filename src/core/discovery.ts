import * as nodeFs from 'node:fs';
import * as path from 'node:path';

import { FileSystemUtils } from '../utils/file-system.js';
import { getActiveChangeIds, getSpecIds } from '../utils/item-discovery.js';
import { formatTaskStatus, getTaskProgressForChange } from '../utils/task-progress.js';
import { getGlobalConfig } from './global-config.js';
import { isKebabId, toKebabCase } from './id.js';
import { inspectOpenSpecRoot } from './openspec-root.js';
import { findRepoPlanningRootSync, hasGitBoundarySync } from './planning-home.js';
import { classifyOpenSpecDir, readProjectConfig, storePointerProblem } from './project-config.js';
import { extractFirstPurposeLine, fetchRecipe } from './references.js';
import { inspectRegisteredStore } from './root-selection.js';
import { makeStoreDiagnostic, type StoreDiagnostic } from './store/errors.js';
import {
  listStoreRegistryEntries,
  readStoreRegistryState,
  type StoreRegistryEntry,
} from './store/foundation.js';
import {
  gitCurrentBranch,
  gitHasUncommittedChanges,
  gitHeadCommit,
  gitIsLinkedWorktree,
  gitOriginUrl,
  gitPathDiffersFromRef,
  gitTopLevel,
  gitWorktreeListPorcelain,
  isGitRepositoryAtRoot,
  repoNameFromGitUrl,
} from './store/git.js';
import { getStoreRootForBackend } from './store/registry.js';

const fs = nodeFs.promises;
const MAX_SPECS_PER_LOCATION = 200;

export interface DiscoveredSpecSummary {
  id: string;
  summary: string;
}

export interface DiscoveredChangeEntry {
  name: string;
  rootPath: string;
  branch: string | null;
  isWorktree: boolean;
  status: string;
  completedTasks: number;
  totalTasks: number;
  lastModified: string;
}

export interface DiscoveredWorktreeSummary {
  path: string;
  branch: string | null;
  isDirty: boolean | null;
}

export interface DiscoveredLocationGit {
  isRepository: boolean;
  branch: string | null;
  isDirty: boolean | null;
}

export interface DiscoveredPlanningLocation {
  id: string;
  kind: 'local' | 'store';
  path: string;
  accessible: boolean;
  writable: boolean;
  healthy: boolean;
  isCurrentRepo: boolean;
  isDeclaredByCurrentRepo: boolean;
  isReferenced: boolean;
  originMatch: boolean;
  fetchSpecTemplate?: string;
  git: DiscoveredLocationGit;
  specs: DiscoveredSpecSummary[];
  specsTruncated: boolean;
  changes: DiscoveredChangeEntry[];
  worktrees: DiscoveredWorktreeSummary[];
  diagnostics: StoreDiagnostic[];
}

export type DefaultLocationReason = 'nearest' | 'declared' | 'global_default' | 'only_store';

export interface DefaultLocationSummary {
  id: string;
  kind: 'local' | 'store';
  path: string;
  reason: DefaultLocationReason;
}

export interface PlanningContextDiscovery {
  cwd: string;
  gitRoot: string | null;
  isGitWorktree: boolean;
  gitBranch: string | null;
  originMatch: string | null;
  defaultLocation: DefaultLocationSummary | null;
  locations: DiscoveredPlanningLocation[];
  diagnostics: StoreDiagnostic[];
}

export interface DiscoverPlanningContextOptions {
  startPath?: string;
  globalDataDir?: string;
}

function canonicalOrResolved(targetPath: string): string {
  try {
    return FileSystemUtils.canonicalizeExistingPath(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

async function checkAccess(targetPath: string, mode: number): Promise<boolean> {
  try {
    await fs.access(targetPath, mode);
    return true;
  } catch {
    return false;
  }
}

function findQualifyingLocalRootSync(startPath: string): string | null {
  let candidate = findRepoPlanningRootSync(startPath);
  while (candidate) {
    const { hasPlanningShape, pointer } = classifyOpenSpecDir(candidate);
    if (hasPlanningShape || pointer.filePath) {
      return candidate;
    }
    if (hasGitBoundarySync(candidate)) {
      return null;
    }
    const parent = path.dirname(candidate);
    if (parent === candidate) {
      return null;
    }
    candidate = findRepoPlanningRootSync(parent);
  }
  return null;
}

async function getLatestMtimeIso(dirPath: string): Promise<string> {
  try {
    const stats = await fs.stat(dirPath);
    let maxTime = stats.mtimeMs;
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      try {
        const entryStat = await fs.stat(fullPath);
        if (entryStat.mtimeMs > maxTime) {
          maxTime = entryStat.mtimeMs;
        }
      } catch {
        // Ignore transient entries
      }
    }
    return new Date(maxTime).toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}

async function collectSpecSummaries(
  rootPath: string
): Promise<{ specs: DiscoveredSpecSummary[]; truncated: boolean }> {
  const specIds = await getSpecIds(rootPath);
  const truncated = specIds.length > MAX_SPECS_PER_LOCATION;
  const slice = specIds.slice(0, MAX_SPECS_PER_LOCATION);
  const specs: DiscoveredSpecSummary[] = [];

  for (const id of slice) {
    const specFile = path.join(rootPath, 'openspec', 'specs', id, 'spec.md');
    let summary = '';
    try {
      const content = await fs.readFile(specFile, 'utf-8');
      summary = extractFirstPurposeLine(content);
    } catch {
      summary = '';
    }
    specs.push({ id, summary });
  }

  return { specs, truncated };
}

async function buildChangeEntry(
  rootPath: string,
  name: string,
  branch: string | null,
  isWorktree: boolean
): Promise<DiscoveredChangeEntry> {
  const changesDir = path.join(rootPath, 'openspec', 'changes');
  const changeDir = path.join(changesDir, name);
  const progress = await getTaskProgressForChange(changesDir, name, rootPath);
  const lastModified = await getLatestMtimeIso(changeDir);

  return {
    name,
    rootPath,
    branch,
    isWorktree,
    status: formatTaskStatus(progress),
    completedTasks: progress.completed,
    totalTasks: progress.total,
    lastModified,
  };
}

async function inspectLocation(input: {
  id: string;
  kind: 'local' | 'store';
  rawPath: string;
  isCurrentRepo: boolean;
  isDeclaredByCurrentRepo: boolean;
  isReferenced: boolean;
  originMatch: boolean;
}): Promise<DiscoveredPlanningLocation> {
  const locationPath = canonicalOrResolved(input.rawPath);
  const diagnostics: StoreDiagnostic[] = [];

  const exists = nodeFs.existsSync(locationPath);
  const accessible = exists && (await checkAccess(locationPath, nodeFs.constants.R_OK));
  const writable = exists && (await checkAccess(locationPath, nodeFs.constants.W_OK));

  if (!exists) {
    diagnostics.push(
      makeStoreDiagnostic(
        'error',
        'location_missing',
        `Planning location '${input.id}' does not exist at ${locationPath}.`,
        {
          target: locationPath,
          fix:
            input.kind === 'store'
              ? `Restore the checkout at ${locationPath} or run openspec store unregister ${input.id}.`
              : 'Verify the repository path.',
        }
      )
    );
    return {
      id: input.id,
      kind: input.kind,
      path: locationPath,
      accessible: false,
      writable: false,
      healthy: false,
      isCurrentRepo: input.isCurrentRepo,
      isDeclaredByCurrentRepo: input.isDeclaredByCurrentRepo,
      isReferenced: input.isReferenced,
      originMatch: input.originMatch,
      ...(input.kind === 'store' ? { fetchSpecTemplate: fetchRecipe(input.id) } : {}),
      git: { isRepository: false, branch: null, isDirty: null },
      specs: [],
      specsTruncated: false,
      changes: [],
      worktrees: [],
      diagnostics,
    };
  }

  if (!accessible) {
    diagnostics.push(
      makeStoreDiagnostic(
        'error',
        'location_inaccessible',
        `Planning location '${input.id}' at ${locationPath} is not readable.`,
        {
          target: locationPath,
          fix: 'Check filesystem or coding-tool directory permissions.',
        }
      )
    );
  } else if (!writable) {
    diagnostics.push(
      makeStoreDiagnostic(
        'warning',
        'location_not_writable',
        `Planning location '${input.id}' at ${locationPath} is read-only or not writable from this session.`,
        {
          target: locationPath,
          fix: 'Grant write access to this directory in your coding tool before creating or editing changes there.',
        }
      )
    );
  }

  let healthy = false;
  if (accessible) {
    if (input.kind === 'store') {
      const storeInspection = await inspectRegisteredStore(input.id, locationPath);
      switch (storeInspection.kind) {
        case 'ok':
          healthy = true;
          break;
        case 'metadata_missing':
          diagnostics.push(
            makeStoreDiagnostic(
              'error',
              'store_identity_mismatch',
              `Store '${input.id}' is missing identity metadata at ${storeInspection.metadataPath}.`,
              { target: storeInspection.metadataPath, fix: `Run openspec store doctor ${input.id}.` }
            )
          );
          break;
        case 'metadata_id_mismatch':
          diagnostics.push(
            makeStoreDiagnostic(
              'error',
              'store_identity_mismatch',
              `Store '${input.id}' metadata id '${storeInspection.actualId}' does not match its registered id.`,
              { target: 'store.metadata', fix: `Run openspec store doctor ${input.id}.` }
            )
          );
          break;
        case 'metadata_error':
          diagnostics.push(
            makeStoreDiagnostic(
              'error',
              'invalid_store_metadata',
              storeInspection.error instanceof Error
                ? storeInspection.error.message
                : String(storeInspection.error),
              { target: 'store.metadata', fix: `Run openspec store doctor ${input.id}.` }
            )
          );
          break;
        case 'unhealthy_root':
          diagnostics.push(
            makeStoreDiagnostic(
              'error',
              'unhealthy_store_root',
              `Store '${input.id}' does not have a healthy OpenSpec root: ${storeInspection.problems}`,
              { target: 'openspec.root', fix: `Run openspec store doctor ${input.id}.` }
            )
          );
          break;
      }
    } else {
      const rootInspection = await inspectOpenSpecRoot(locationPath);
      healthy = rootInspection.healthy;
      diagnostics.push(...rootInspection.diagnostics);
    }
  }

  const isRepository = accessible ? await isGitRepositoryAtRoot(locationPath) : false;
  const branch = isRepository ? await gitCurrentBranch(locationPath) : null;
  const isDirty = isRepository ? await gitHasUncommittedChanges(locationPath) : null;

  const git: DiscoveredLocationGit = { isRepository, branch, isDirty };
  let specs: DiscoveredSpecSummary[] = [];
  let specsTruncated = false;
  const changes: DiscoveredChangeEntry[] = [];
  const worktrees: DiscoveredWorktreeSummary[] = [];

  if (accessible && healthy) {
    const specResult = await collectSpecSummaries(locationPath);
    specs = specResult.specs;
    specsTruncated = specResult.truncated;

    const primaryChanges = await getActiveChangeIds(locationPath);
    const primarySet = new Set(primaryChanges);
    for (const name of primaryChanges) {
      changes.push(await buildChangeEntry(locationPath, name, branch, false));
    }

    // Purely read-only observation of any linked Git worktrees of this repo so
    // fresh sessions can discover active changes created in separate worktrees
    // and target their exact `rootPath` with `--root <path>`.
    if (isRepository && !(await gitIsLinkedWorktree(locationPath))) {
      const rawWorktrees = await gitWorktreeListPorcelain(locationPath);
      const primaryHead = await gitHeadCommit(locationPath);
      for (const wt of rawWorktrees ?? []) {
        if (wt.bare || wt.prunable || !nodeFs.existsSync(wt.path)) {
          continue;
        }
        const wtPath = canonicalOrResolved(wt.path);
        if (wtPath === locationPath) {
          continue;
        }
        const wtDirty = await gitHasUncommittedChanges(wtPath);
        worktrees.push({ path: wtPath, branch: wt.branch, isDirty: wtDirty });

        const wtChanges = await getActiveChangeIds(wtPath);
        for (const name of wtChanges) {
          // Skip changes that are identical untouched copies inherited from primary HEAD.
          if (primarySet.has(name) && primaryHead) {
            const relChangePath = path.posix.join('openspec', 'changes', name);
            const differs = await gitPathDiffersFromRef(wtPath, primaryHead, relChangePath);
            if (differs === false) {
              continue;
            }
          }
          changes.push(await buildChangeEntry(wtPath, name, wt.branch, true));
        }
      }
    }

    changes.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
  }

  return {
    id: input.id,
    kind: input.kind,
    path: locationPath,
    accessible,
    writable,
    healthy,
    isCurrentRepo: input.isCurrentRepo,
    isDeclaredByCurrentRepo: input.isDeclaredByCurrentRepo,
    isReferenced: input.isReferenced,
    originMatch: input.originMatch,
    ...(input.kind === 'store' ? { fetchSpecTemplate: fetchRecipe(input.id) } : {}),
    git,
    specs,
    specsTruncated,
    changes,
    worktrees,
    diagnostics,
  };
}

/**
 * Purely read-only discovery of all planning locations available from
 * `startPath`: current repo's `openspec/` (if present), any declared `store:`,
 * referenced stores, and all registered stores on this machine — along with
 * their specs, active changes (including in linked Git worktrees, each with
 * its concrete `rootPath`), accessibility/writability, and diagnostics.
 */
export async function discoverPlanningContext(
  options: DiscoverPlanningContextOptions = {}
): Promise<PlanningContextDiscovery> {
  const startPath = canonicalOrResolved(options.startPath ?? process.cwd());
  const diagnostics: StoreDiagnostic[] = [];

  const gitRoot = await gitTopLevel(startPath);
  const isGitWorktree = gitRoot ? await gitIsLinkedWorktree(gitRoot) : false;
  const gitBranch = gitRoot ? await gitCurrentBranch(gitRoot) : null;

  let registryEntries: StoreRegistryEntry[] = [];
  try {
    const registry = await readStoreRegistryState(
      options.globalDataDir ? { globalDataDir: options.globalDataDir } : {}
    );
    registryEntries = registry ? listStoreRegistryEntries(registry) : [];
  } catch (error) {
    diagnostics.push(
      makeStoreDiagnostic(
        'error',
        'store_registry_unreadable',
        error instanceof Error ? error.message : String(error),
        { target: 'store.registry', fix: 'Inspect or repair the OpenSpec store registry.' }
      )
    );
  }

  const registeredIds = registryEntries.map((entry) => entry.id);

  let originMatch: string | null = null;
  if (registeredIds.length > 0) {
    const originUrl = await gitOriginUrl(startPath);
    const repoName = originUrl ? repoNameFromGitUrl(originUrl) : null;
    const candidateId = repoName ? toKebabCase(repoName) : '';
    if (candidateId && isKebabId(candidateId) && registeredIds.includes(candidateId)) {
      originMatch = candidateId;
    }
  }

  const nearestRoot = findQualifyingLocalRootSync(startPath);
  let localPlanningRoot: string | null = null;
  let declaredStoreId: string | null = null;

  if (nearestRoot) {
    const { hasPlanningShape, pointer } = classifyOpenSpecDir(nearestRoot);
    if (hasPlanningShape) {
      localPlanningRoot = nearestRoot;
    } else if (pointer.malformed) {
      const problem = storePointerProblem(pointer.malformed);
      diagnostics.push(
        makeStoreDiagnostic(
          'error',
          'invalid_store_pointer',
          `Invalid store declaration in ${pointer.filePath}: ${problem}.`,
          {
            target: 'store.pointer',
            fix: `Fix or remove the store key in ${pointer.filePath}.`,
          }
        )
      );
    } else if (pointer.value !== undefined) {
      declaredStoreId = pointer.value;
      if (!registeredIds.includes(declaredStoreId)) {
        diagnostics.push(
          makeStoreDiagnostic(
            'error',
            'declared_store_unregistered',
            `This project declares store '${declaredStoreId}' in ${pointer.filePath}, which is not registered on this machine.`,
            {
              target: 'store.pointer',
              fix: `Register the store with openspec store register <path> --id ${declaredStoreId}.`,
            }
          )
        );
      }
    } else {
      localPlanningRoot = nearestRoot;
    }
  }

  const configuredDefaultStore = getGlobalConfig().defaultStore;
  if (configuredDefaultStore && !registeredIds.includes(configuredDefaultStore)) {
    diagnostics.push(
      makeStoreDiagnostic(
        'warning',
        'default_store_unregistered',
        `Global defaultStore '${configuredDefaultStore}' is not registered on this machine.`,
        {
          target: 'config.defaultStore',
          fix: `Register '${configuredDefaultStore}' or run openspec config unset defaultStore.`,
        }
      )
    );
  }

  const referencedStoreIds = new Set<string>();
  const referenceSourcePath =
    localPlanningRoot ??
    (declaredStoreId
      ? registryEntries.find((e) => e.id === declaredStoreId)?.backend.local_path
      : undefined);
  if (referenceSourcePath && nodeFs.existsSync(referenceSourcePath)) {
    const config = readProjectConfig(referenceSourcePath);
    for (const ref of config?.references ?? []) {
      referencedStoreIds.add(ref.id);
    }
  }

  const canonicalLocal = localPlanningRoot ? canonicalOrResolved(localPlanningRoot) : null;
  const locations: DiscoveredPlanningLocation[] = [];
  let localMatchedStoreId: string | null = null;

  for (const entry of registryEntries) {
    const rawPath = getStoreRootForBackend(entry.backend);
    const canonicalStore = canonicalOrResolved(rawPath);
    const isCurrentRepo = canonicalLocal !== null && canonicalStore === canonicalLocal;
    if (isCurrentRepo) {
      localMatchedStoreId = entry.id;
    }

    const inspected = await inspectLocation({
      id: entry.id,
      kind: 'store',
      rawPath,
      isCurrentRepo,
      isDeclaredByCurrentRepo: declaredStoreId === entry.id,
      isReferenced: referencedStoreIds.has(entry.id),
      originMatch: originMatch === entry.id,
    });
    locations.push(inspected);
  }

  if (canonicalLocal && !localMatchedStoreId) {
    const localInspected = await inspectLocation({
      id: 'local',
      kind: 'local',
      rawPath: canonicalLocal,
      isCurrentRepo: true,
      isDeclaredByCurrentRepo: false,
      isReferenced: false,
      originMatch: false,
    });
    locations.unshift(localInspected);
  }

  let defaultLocation: DefaultLocationSummary | null = null;
  if (canonicalLocal) {
    const localLoc = locations.find((l) => l.isCurrentRepo);
    if (localLoc) {
      defaultLocation = {
        id: localLoc.id,
        kind: localLoc.kind,
        path: localLoc.path,
        reason: 'nearest',
      };
    }
  } else if (declaredStoreId) {
    const declaredLoc = locations.find((l) => l.kind === 'store' && l.id === declaredStoreId);
    if (declaredLoc && declaredLoc.healthy) {
      defaultLocation = {
        id: declaredLoc.id,
        kind: 'store',
        path: declaredLoc.path,
        reason: 'declared',
      };
    }
  } else if (configuredDefaultStore) {
    const globalLoc = locations.find((l) => l.kind === 'store' && l.id === configuredDefaultStore);
    if (globalLoc && globalLoc.healthy) {
      defaultLocation = {
        id: globalLoc.id,
        kind: 'store',
        path: globalLoc.path,
        reason: 'global_default',
      };
    }
  } else {
    const healthyStores = locations.filter((l) => l.kind === 'store' && l.healthy);
    if (healthyStores.length === 1) {
      const only = healthyStores[0];
      defaultLocation = {
        id: only.id,
        kind: 'store',
        path: only.path,
        reason: 'only_store',
      };
    }
  }

  return {
    cwd: startPath,
    gitRoot,
    isGitWorktree,
    gitBranch,
    originMatch,
    defaultLocation,
    locations,
    diagnostics,
  };
}
