import * as nodeFs from 'node:fs';
import * as path from 'node:path';

import { FileSystemUtils } from '../utils/file-system.js';
import { getActiveChangeIds } from '../utils/item-discovery.js';
import { formatTaskStatus, getTaskProgressForChange } from '../utils/task-progress.js';
import { getGlobalConfig } from './global-config.js';
import { inspectOpenSpecRoot } from './openspec-root.js';
import { classifyOpenSpecDir, storePointerProblem } from './project-config.js';
import { collectSpecEntries, type ReferenceSpecEntry } from './references.js';
import {
  findQualifyingRootSync,
  inspectRegisteredStore,
  type RegisteredStoreInspection,
} from './root-selection.js';
import { makeStoreDiagnostic, type StoreDiagnostic } from './store/errors.js';
import {
  listStoreRegistryEntries,
  readStoreRegistryState,
  type StoreRegistryEntry,
} from './store/foundation.js';
import {
  gitHeadCommit,
  gitIsLinkedWorktree,
  gitPathDiffersFromRef,
  gitWorktreeListPorcelain,
  isGitRepositoryAtRoot,
} from './store/git.js';
import { getStoreRootForBackend } from './store/registry.js';

const fs = nodeFs.promises;

export interface DiscoveredChangeEntry {
  name: string;
  rootPath: string;
  branch: string | null;
  isWorktree: boolean;
  status: string;
  completedTasks: number;
  totalTasks: number;
}

export interface DiscoveredWorktreeSummary {
  path: string;
  branch: string | null;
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
  specs: ReferenceSpecEntry[];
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

async function hasAccess(targetPath: string, mode: number): Promise<boolean> {
  try {
    await fs.access(targetPath, mode);
    return true;
  } catch {
    return false;
  }
}

function diagnosticForStoreInspection(
  id: string,
  inspection: Exclude<RegisteredStoreInspection, { kind: 'ok' }>
): StoreDiagnostic {
  const fix = `Run openspec store doctor ${id}.`;
  switch (inspection.kind) {
    case 'metadata_missing':
      return makeStoreDiagnostic(
        'error',
        'store_identity_mismatch',
        `Store '${id}' is missing identity metadata at ${inspection.metadataPath}.`,
        { target: inspection.metadataPath, fix }
      );
    case 'metadata_id_mismatch':
      return makeStoreDiagnostic(
        'error',
        'store_identity_mismatch',
        `Store '${id}' metadata id '${inspection.actualId}' does not match its registered id.`,
        { target: 'store.metadata', fix }
      );
    case 'metadata_error':
      return makeStoreDiagnostic(
        'error',
        'invalid_store_metadata',
        inspection.error instanceof Error ? inspection.error.message : String(inspection.error),
        { target: 'store.metadata', fix }
      );
    case 'unhealthy_root':
      return makeStoreDiagnostic(
        'error',
        'unhealthy_store_root',
        `Store '${id}' does not have a healthy OpenSpec root: ${inspection.problems}`,
        { target: 'openspec.root', fix }
      );
  }
}

async function buildChangeEntry(
  rootPath: string,
  name: string,
  branch: string | null,
  isWorktree: boolean
): Promise<DiscoveredChangeEntry> {
  const changesDir = path.join(rootPath, 'openspec', 'changes');
  const progress = await getTaskProgressForChange(changesDir, name, rootPath);
  return {
    name,
    rootPath,
    branch,
    isWorktree,
    status: formatTaskStatus(progress),
    completedTasks: progress.completed,
    totalTasks: progress.total,
  };
}

async function inspectLocation(input: {
  id: string;
  kind: 'local' | 'store';
  rawPath: string;
  isCurrentRepo: boolean;
  isDeclaredByCurrentRepo: boolean;
}): Promise<DiscoveredPlanningLocation> {
  const locationPath = canonicalOrResolved(input.rawPath);
  const diagnostics: StoreDiagnostic[] = [];
  const exists = nodeFs.existsSync(locationPath);
  const accessible = exists && (await hasAccess(locationPath, nodeFs.constants.R_OK));
  const writable = exists && (await hasAccess(locationPath, nodeFs.constants.W_OK));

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
  } else if (!accessible) {
    diagnostics.push(
      makeStoreDiagnostic(
        'error',
        'location_inaccessible',
        `Planning location '${input.id}' at ${locationPath} is not readable.`,
        { target: locationPath, fix: 'Check filesystem or coding-tool directory permissions.' }
      )
    );
  } else if (!writable) {
    diagnostics.push(
      makeStoreDiagnostic(
        'warning',
        'location_not_writable',
        `Planning location '${input.id}' at ${locationPath} is read-only or not writable from this session.`,
        { target: locationPath, fix: 'Grant write access before creating or editing changes there.' }
      )
    );
  }

  let healthy = false;
  if (accessible) {
    if (input.kind === 'store') {
      const storeInspection = await inspectRegisteredStore(input.id, locationPath);
      if (storeInspection.kind === 'ok') {
        healthy = true;
      } else {
        diagnostics.push(diagnosticForStoreInspection(input.id, storeInspection));
      }
    } else {
      const rootInspection = await inspectOpenSpecRoot(locationPath);
      healthy = rootInspection.healthy;
      diagnostics.push(...rootInspection.diagnostics);
    }
  }

  let specs: ReferenceSpecEntry[] = [];
  const changes: DiscoveredChangeEntry[] = [];
  const worktrees: DiscoveredWorktreeSummary[] = [];

  if (accessible && healthy) {
    specs = await collectSpecEntries(locationPath);

    let primaryBranch: string | null = null;
    const rawWorktrees =
      (await isGitRepositoryAtRoot(locationPath)) && !(await gitIsLinkedWorktree(locationPath))
        ? ((await gitWorktreeListPorcelain(locationPath)) ?? [])
        : [];
    const linkedWorktrees: Array<{ path: string; branch: string | null }> = [];
    for (const wt of rawWorktrees) {
      if (wt.bare || wt.prunable || !nodeFs.existsSync(wt.path)) continue;
      const wtPath = canonicalOrResolved(wt.path);
      if (wtPath === locationPath) {
        primaryBranch = wt.branch;
      } else {
        linkedWorktrees.push({ path: wtPath, branch: wt.branch });
        worktrees.push({ path: wtPath, branch: wt.branch });
      }
    }

    const primaryChanges = await getActiveChangeIds(locationPath);
    const primarySet = new Set(primaryChanges);
    for (const name of primaryChanges) {
      changes.push(await buildChangeEntry(locationPath, name, primaryBranch, false));
    }

    // Lazily fetch primary HEAD only when a linked worktree shares a change name
    // with the primary checkout so untouched inherited copies are skipped.
    let primaryHead: string | null | undefined;
    for (const wt of linkedWorktrees) {
      for (const name of await getActiveChangeIds(wt.path)) {
        if (primarySet.has(name)) {
          if (primaryHead === undefined) {
            primaryHead = await gitHeadCommit(locationPath);
          }
          if (primaryHead) {
            const relChangePath = path.posix.join('openspec', 'changes', name);
            if ((await gitPathDiffersFromRef(wt.path, primaryHead, relChangePath)) === false) {
              continue;
            }
          }
        }
        changes.push(await buildChangeEntry(wt.path, name, wt.branch, true));
      }
    }

    changes.sort((a, b) => a.name.localeCompare(b.name) || a.rootPath.localeCompare(b.rootPath));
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
    specs,
    changes,
    worktrees,
    diagnostics,
  };
}

function selectDefaultLocation(
  locations: DiscoveredPlanningLocation[],
  canonicalLocal: string | null,
  declaredStoreId: string | null,
  configuredDefaultStore: string | undefined
): DefaultLocationSummary | null {
  const toSummary = (
    loc: DiscoveredPlanningLocation,
    reason: DefaultLocationReason
  ): DefaultLocationSummary => ({ id: loc.id, kind: loc.kind, path: loc.path, reason });

  if (canonicalLocal) {
    const localLoc = locations.find((l) => l.isCurrentRepo);
    return localLoc ? toSummary(localLoc, 'nearest') : null;
  }
  if (declaredStoreId) {
    const declared = locations.find((l) => l.kind === 'store' && l.id === declaredStoreId && l.healthy);
    return declared ? toSummary(declared, 'declared') : null;
  }
  if (configuredDefaultStore) {
    const globalDef = locations.find(
      (l) => l.kind === 'store' && l.id === configuredDefaultStore && l.healthy
    );
    return globalDef ? toSummary(globalDef, 'global_default') : null;
  }
  const healthyStores = locations.filter((l) => l.kind === 'store' && l.healthy);
  return healthyStores.length === 1 ? toSummary(healthyStores[0], 'only_store') : null;
}

/**
 * Purely read-only discovery of all planning locations available from
 * `startPath`: current repo's `openspec/` (if present), any declared `store:`,
 * and all registered stores on this machine — along with their specs, active
 * changes (including in linked Git worktrees, each with its concrete
 * `rootPath`), accessibility/writability, and diagnostics.
 */
export async function discoverPlanningContext(
  options: DiscoverPlanningContextOptions = {}
): Promise<PlanningContextDiscovery> {
  const startPath = canonicalOrResolved(options.startPath ?? process.cwd());
  const diagnostics: StoreDiagnostic[] = [];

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

  const registeredIds = new Set(registryEntries.map((entry) => entry.id));
  const nearestRoot = findQualifyingRootSync(startPath);
  let localPlanningRoot: string | null = null;
  let declaredStoreId: string | null = null;

  if (nearestRoot) {
    const { hasPlanningShape, pointer } = classifyOpenSpecDir(nearestRoot);
    if (hasPlanningShape || (!pointer.malformed && pointer.value === undefined)) {
      localPlanningRoot = nearestRoot;
    } else if (pointer.malformed) {
      diagnostics.push(
        makeStoreDiagnostic(
          'error',
          'invalid_store_pointer',
          `Invalid store declaration in ${pointer.filePath}: ${storePointerProblem(pointer.malformed)}.`,
          { target: 'store.pointer', fix: `Fix or remove the store key in ${pointer.filePath}.` }
        )
      );
    } else if (pointer.value !== undefined) {
      declaredStoreId = pointer.value;
      if (!registeredIds.has(declaredStoreId)) {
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
    }
  }

  const configuredDefaultStore = getGlobalConfig().defaultStore;
  if (configuredDefaultStore && !registeredIds.has(configuredDefaultStore)) {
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

  const canonicalLocal = localPlanningRoot ? canonicalOrResolved(localPlanningRoot) : null;
  let localMatchedStore = false;

  const locations = await Promise.all(
    registryEntries.map((entry) => {
      const rawPath = getStoreRootForBackend(entry.backend);
      const isCurrentRepo = canonicalLocal !== null && canonicalOrResolved(rawPath) === canonicalLocal;
      if (isCurrentRepo) localMatchedStore = true;
      return inspectLocation({
        id: entry.id,
        kind: 'store',
        rawPath,
        isCurrentRepo,
        isDeclaredByCurrentRepo: declaredStoreId === entry.id,
      });
    })
  );

  if (canonicalLocal && !localMatchedStore) {
    locations.unshift(
      await inspectLocation({
        id: 'local',
        kind: 'local',
        rawPath: canonicalLocal,
        isCurrentRepo: true,
        isDeclaredByCurrentRepo: false,
      })
    );
  }

  return {
    cwd: startPath,
    defaultLocation: selectDefaultLocation(
      locations,
      canonicalLocal,
      declaredStoreId,
      configuredDefaultStore
    ),
    locations,
    diagnostics,
  };
}
