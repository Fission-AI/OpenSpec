/**
 * Shared OpenSpec root resolution for normal commands.
 *
 * Normal commands (`new change`, `status`, `instructions`, `list`, `show`,
 * `validate`, `archive`) resolve one OpenSpec root through this module:
 *
 * - `--store <id>` selects a registered store's root.
 * - Without `--store`, the nearest ancestor containing `openspec/` wins.
 *   Leftover workspace view state is never considered a root here.
 * - With no nearest root, a global `defaultStore` (if set) is the last
 *   machine-level fallback before the selection hint error.
 * - With no nearest root and no default, registered stores produce a
 *   selection hint error; otherwise commands may treat the current
 *   directory as an implicit root.
 *
 * Diagnostic codes reuse the store taxonomy where an error passes
 * through unchanged (`invalid_store_id`, metadata parse failures);
 * resolver-specific failures use the normal-command codes below
 * (`unknown_store`, `no_registered_stores`, `store_identity_mismatch`,
 * `unhealthy_store_root`, `store_path_not_supported`,
 * `invalid_store_pointer`, `no_root_with_registered_stores`,
 * `no_openspec_root`).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { StoreError } from './store/errors.js';
import {
  getStoreMetadataPath,
  listStoreRegistryEntries,
  readStoreRegistryState,
  readOptionalStoreMetadataState,
  validateStoreId,
} from './store/foundation.js';
import { getStoreRootForBackend } from './store/registry.js';
import {
  gitCommonDir,
  gitIsLinkedWorktree,
  gitOriginUrl,
  repoNameFromGitUrl,
} from './store/git.js';
import { toKebabCase, isKebabId } from './id.js';
import { inspectOpenSpecRoot } from './openspec-root.js';
import {
  findRepoPlanningRootSync,
  hasGitBoundarySync,
  type PlanningHome,
} from './planning-home.js';
import { classifyOpenSpecDir, storePointerProblem } from './project-config.js';
import { getGlobalConfig } from './global-config.js';
import { FileSystemUtils } from '../utils/file-system.js';

export type OpenSpecRootSource =
  | 'root'
  | 'store'
  | 'declared'
  | 'global_default'
  | 'nearest'
  | 'implicit';

export type RootResolutionState = 'unconfigured' | 'broken';

export type RootResolutionOrigin =
  | 'none'
  | 'declared'
  | 'global_default'
  | 'root'
  | 'store'
  | 'registry';

export interface RootResolutionFailure {
  state: RootResolutionState;
  origin: RootResolutionOrigin;
}

export interface StoreSelectorOptions {
  root?: string;
  store?: string;
  storePath?: string;
}

export interface ResolveOpenSpecRootOptions extends StoreSelectorOptions {
  startPath?: string;
  allowImplicitRoot?: boolean;
  globalDataDir?: string;
}

export interface ResolvedOpenSpecRoot {
  path: string;
  changesDir: string;
  specsDir: string;
  archiveDir: string;
  defaultSchema: 'spec-driven';
  source: OpenSpecRootSource;
  storeId?: string;
  /** Canonical path of the repo whose `openspec/config.yaml` declared `store:`. */
  declaredFrom?: string;
}

export interface RootSelectionDiagnostic {
  severity: 'error';
  code: string;
  message: string;
  target?: string;
  fix?: string;
}

export class RootSelectionError extends Error {
  readonly diagnostic: RootSelectionDiagnostic;
  readonly resolution?: RootResolutionFailure;

  constructor(
    message: string,
    code: string,
    options: { target?: string; fix?: string; resolution?: RootResolutionFailure } = {}
  ) {
    super(message);
    this.name = 'RootSelectionError';
    const { resolution, ...diagnosticOptions } = options;
    this.diagnostic = {
      severity: 'error',
      code,
      message,
      ...diagnosticOptions,
    };
    if (resolution) {
      this.resolution = resolution;
    }
  }
}

export function isRootSelectionError(error: unknown): error is RootSelectionError {
  return error instanceof RootSelectionError;
}

function fromStoreError(error: unknown, resolution?: RootResolutionFailure): never {
  if (error instanceof StoreError) {
    throw new RootSelectionError(error.message, error.diagnostic.code, {
      ...(error.diagnostic.target ? { target: error.diagnostic.target } : {}),
      ...(error.diagnostic.fix ? { fix: error.diagnostic.fix } : {}),
      ...(resolution ? { resolution } : {}),
    });
  }

  throw error;
}

function doctorFix(id: string): string {
  return `Run openspec store doctor ${id} to inspect it.`;
}

function makeRoot(
  rootPath: string,
  source: OpenSpecRootSource,
  storeId?: string
): ResolvedOpenSpecRoot {
  return {
    path: rootPath,
    changesDir: path.join(rootPath, 'openspec', 'changes'),
    specsDir: path.join(rootPath, 'openspec', 'specs'),
    archiveDir: path.join(rootPath, 'openspec', 'changes', 'archive'),
    defaultSchema: 'spec-driven',
    source,
    ...(storeId ? { storeId } : {}),
  };
}

function canonicalDirectory(startPath: string): string {
  const resolved = path.resolve(startPath);

  try {
    const stats = fs.statSync(resolved);
    const dir = stats.isDirectory() ? resolved : path.dirname(resolved);
    return FileSystemUtils.canonicalizeExistingPath(dir);
  } catch {
    return resolved;
  }
}

function originForStoreSource(
  source: OpenSpecRootSource
): Exclude<RootResolutionOrigin, 'none' | 'root' | 'registry'> {
  if (source === 'declared') return 'declared';
  if (source === 'global_default') return 'global_default';
  return 'store';
}

async function resolveStoreRoot(
  id: string,
  globalDataDir?: string,
  source: OpenSpecRootSource = 'store'
): Promise<ResolvedOpenSpecRoot> {
  const resolution: RootResolutionFailure = {
    state: 'broken',
    origin: originForStoreSource(source),
  };

  try {
    validateStoreId(id);
  } catch (error) {
    fromStoreError(error, resolution);
  }

  let registry;
  try {
    registry = await readStoreRegistryState(globalDataDir ? { globalDataDir } : {});
  } catch (error) {
    fromStoreError(error, resolution);
  }
  const entries = registry ? listStoreRegistryEntries(registry) : [];
  const entry = entries.find((candidate) => candidate.id === id);

  if (!entry) {
    if (entries.length === 0) {
      throw new RootSelectionError(
        `Unknown store '${id}'. No stores are registered.`,
        'no_registered_stores',
        {
          target: 'store.id',
          fix: `Run openspec store setup ${id} or openspec store register <path> first.`,
          resolution,
        }
      );
    }

    throw new RootSelectionError(
      `Unknown store '${id}'. Registered stores: ${entries
        .map((candidate) => candidate.id)
        .join(', ')}.`,
      'unknown_store',
      {
        target: 'store.id',
        fix: 'Pass a registered store id, or run openspec store list.',
        resolution,
      }
    );
  }

  const storeRoot = getStoreRootForBackend(entry.backend);
  const inspection = await inspectRegisteredStore(id, storeRoot);

  switch (inspection.kind) {
    case 'metadata_error':
      return fromStoreError(inspection.error, resolution);
    case 'metadata_missing':
      // The doctor pointer lives in the message because human-mode command
      // wrappers print only the message, not the fix field.
      throw new RootSelectionError(
        `Store '${id}' is missing identity metadata at ${inspection.metadataPath}. ${doctorFix(id)}`,
        'store_identity_mismatch',
        { target: 'store.metadata', fix: doctorFix(id), resolution }
      );
    case 'metadata_id_mismatch':
      throw new RootSelectionError(
        `Store '${id}' metadata id '${inspection.actualId}' does not match its registered id. ${doctorFix(id)}`,
        'store_identity_mismatch',
        { target: 'store.metadata', fix: doctorFix(id), resolution }
      );
    case 'unhealthy_root':
      throw new RootSelectionError(
        `Store '${id}' does not have a healthy OpenSpec root at ${storeRoot}: ${inspection.problems} ${doctorFix(id)}`,
        'unhealthy_store_root',
        { target: 'openspec.root', fix: doctorFix(id), resolution }
      );
    case 'ok':
      return makeRoot(inspection.canonicalRoot, source, id);
    default: {
      // Exhaustiveness guard: a new inspection kind must be handled
      // here explicitly, not fall through to an undefined root.
      const unhandled: never = inspection;
      throw new Error(`Unhandled store inspection kind: ${JSON.stringify(unhandled)}`);
    }
  }
}

/**
 * The metadata-identity and root-health stages of registered-store
 * resolution, as a non-throwing result. `resolveStoreRoot` maps each
 * failure kind to its established error; the reference index assembler
 * maps them to warnings. One shared inspection path — never fork it.
 */
export type RegisteredStoreInspection =
  | { kind: 'ok'; canonicalRoot: string }
  | { kind: 'metadata_error'; error: unknown }
  | { kind: 'metadata_missing'; metadataPath: string }
  | { kind: 'metadata_id_mismatch'; actualId: string }
  | { kind: 'unhealthy_root'; problems: string };

export async function inspectRegisteredStore(
  id: string,
  storeRoot: string
): Promise<RegisteredStoreInspection> {
  // Identity (metadata) failures win before root-health diagnostics.
  let metadata;
  try {
    metadata = await readOptionalStoreMetadataState(storeRoot);
  } catch (error) {
    return { kind: 'metadata_error', error };
  }

  if (!metadata) {
    return { kind: 'metadata_missing', metadataPath: getStoreMetadataPath(storeRoot) };
  }

  if (metadata.id !== id) {
    return { kind: 'metadata_id_mismatch', actualId: metadata.id };
  }

  const inspection = await inspectOpenSpecRoot(storeRoot);
  if (!inspection.healthy) {
    const problems =
      inspection.diagnostics.map((diagnostic) => diagnostic.message).join(' ') ||
      'OpenSpec root is missing or incomplete.';
    return { kind: 'unhealthy_root', problems };
  }

  return { kind: 'ok', canonicalRoot: FileSystemUtils.canonicalizeExistingPath(storeRoot) };
}

/**
 * Classifies the nearest `openspec/` directory (slice 3.2): a planning
 * shape (specs/ or changes/ directories) is a real root and wins —
 * fallback never override. A config-only directory with a `store:`
 * pointer resolves the declared store; without one, it stays a root
 * (today's behavior for freshly initialized minimal roots).
 */
/**
 * The nearest-root walk, qualified: an `openspec/` DIRECTORY alone is
 * not a root — it must carry a planning shape or a config file.
 * Without this, the recommended `~/openspec/<id>` store layout would
 * make $HOME a phantom root that captures every command under the
 * home tree.
 */
export function findQualifyingRootSync(startPath: string): string | null {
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

/**
 * Infers a registered store id for an explicit `--root <path>` purely read-only:
 * 1. Canonical path equals a registered store's canonical path, OR
 * 2. `canonicalRoot` is a linked Git worktree sharing `gitCommonDir` with a
 *    registered Git store (guarded by `isGitRepositoryAtRoot` inside `gitCommonDir`).
 * Never fails root resolution and never spawns git for non-worktree local roots.
 */
async function matchesCommittedMetadataIfPresent(
  canonicalRoot: string,
  candidateId: string
): Promise<boolean> {
  try {
    const metadata = await readOptionalStoreMetadataState(canonicalRoot);
    return metadata === null || metadata.id === candidateId;
  } catch {
    return false;
  }
}

async function inferRegisteredStoreIdForPath(
  canonicalRoot: string,
  globalDataDir?: string
): Promise<string | undefined> {
  const registry = await readStoreRegistryState(globalDataDir ? { globalDataDir } : {}).catch(
    () => null
  );
  const entries = registry ? listStoreRegistryEntries(registry) : [];
  if (entries.length === 0) return undefined;

  for (const entry of entries) {
    try {
      if (
        FileSystemUtils.canonicalizeExistingPath(getStoreRootForBackend(entry.backend)) ===
        canonicalRoot
      ) {
        return (await matchesCommittedMetadataIfPresent(canonicalRoot, entry.id))
          ? entry.id
          : undefined;
      }
    } catch {
      // Skip missing registered path
    }
  }

  if (await gitIsLinkedWorktree(canonicalRoot)) {
    const rootCommonDir = await gitCommonDir(canonicalRoot);
    if (rootCommonDir) {
      for (const entry of entries) {
        const entryRoot = getStoreRootForBackend(entry.backend);
        if ((await gitCommonDir(entryRoot)) === rootCommonDir) {
          return (await matchesCommittedMetadataIfPresent(canonicalRoot, entry.id))
            ? entry.id
            : undefined;
        }
      }
    }
  }

  return undefined;
}

async function resolveExplicitPathRoot(
  rawRootPath: string,
  globalDataDir?: string
): Promise<ResolvedOpenSpecRoot> {
  const resolution: RootResolutionFailure = { state: 'broken', origin: 'root' };
  const trimmed = rawRootPath.trim();
  if (!trimmed) {
    throw new RootSelectionError('Root path cannot be empty.', 'invalid_root_path', {
      target: 'openspec.root',
      fix: 'Pass a directory containing openspec/ to --root <path>.',
      resolution,
    });
  }

  const resolved = path.resolve(trimmed);
  let stats: fs.Stats;
  try {
    stats = fs.statSync(resolved);
  } catch {
    throw new RootSelectionError(
      `OpenSpec root path does not exist: ${resolved}.`,
      'root_not_found',
      {
        target: resolved,
        fix: 'Pass an existing directory containing openspec/ to --root <path>.',
        resolution,
      }
    );
  }

  if (!stats.isDirectory()) {
    throw new RootSelectionError(
      `OpenSpec root path is not a directory: ${resolved}.`,
      'invalid_root_path',
      {
        target: resolved,
        fix: 'Pass a directory containing openspec/ to --root <path>.',
        resolution,
      }
    );
  }

  const canonicalRoot = FileSystemUtils.canonicalizeExistingPath(resolved);
  const { hasPlanningShape, pointer } = classifyOpenSpecDir(canonicalRoot);

  // Fail closed on config-only pointer repos: `--root <path>` addresses that
  // exact directory and never silently redirects writes to another checkout.
  if (!hasPlanningShape && (pointer.value !== undefined || pointer.malformed)) {
    if (pointer.malformed) {
      const problem = storePointerProblem(pointer.malformed);
      throw new RootSelectionError(
        `Directory ${canonicalRoot} is a store-pointer config with an invalid store declaration (${problem}) and has no local specs/ or changes/.`,
        'root_is_store_pointer',
        {
          target: canonicalRoot,
          fix: `Fix ${pointer.filePath}, or pass an OpenSpec root directory directly to --root <path>.`,
          resolution,
        }
      );
    }

    throw new RootSelectionError(
      `Directory ${canonicalRoot} only declares store '${pointer.value}' (${pointer.filePath}) and is not an OpenSpec root itself; --root does not redirect to another checkout.`,
      'root_is_store_pointer',
      {
        target: canonicalRoot,
        fix: `Pass --store ${pointer.value}, or pass the store or worktree directory directly to --root <path>.`,
        resolution,
      }
    );
  }

  const inspection = await inspectOpenSpecRoot(canonicalRoot);
  // Match nearest-root semantics for legacy OpenSpec roots that have specs/ or
  // changes/ without an openspec/config.yaml file.
  const healthyLegacyRoot =
    hasPlanningShape &&
    inspection.present === true &&
    inspection.diagnostics.length > 0 &&
    inspection.diagnostics.every((d) => d.code === 'openspec_config_missing');
  if (!inspection.healthy && !healthyLegacyRoot) {
    const problems =
      inspection.diagnostics.map((d) => d.message).join(' ') ||
      'Directory does not contain a healthy openspec/ root.';
    throw new RootSelectionError(
      `Directory ${canonicalRoot} does not have a healthy OpenSpec root: ${problems}`,
      'unhealthy_openspec_root',
      {
        target: canonicalRoot,
        fix: 'Run `openspec init` in that directory or pass a path containing a valid openspec/ tree.',
        resolution,
      }
    );
  }

  const inferredStoreId = await inferRegisteredStoreIdForPath(canonicalRoot, globalDataDir);
  return makeRoot(canonicalRoot, 'root', inferredStoreId);
}

async function resolveNearestOrDeclaredRoot(
  nearestRoot: string,
  globalDataDir?: string
): Promise<ResolvedOpenSpecRoot> {
  const { hasPlanningShape, pointer } = classifyOpenSpecDir(nearestRoot);

  if (hasPlanningShape) {
    if (pointer.value !== undefined) {
      console.error(
        `Warning: ${pointer.filePath} declares store '${pointer.value}', but this directory is a real OpenSpec root; the declaration is ignored.`
      );
    }
    return makeRoot(nearestRoot, 'nearest');
  }

  if (pointer.malformed) {
    const problem = storePointerProblem(pointer.malformed);
    throw new RootSelectionError(
      `Invalid store declaration in ${pointer.filePath}: ${problem}.`,
      'invalid_store_pointer',
      {
        target: 'store.pointer',
        fix:
          pointer.malformed === 'unparseable'
            ? `Fix the YAML syntax in ${pointer.filePath}.`
            : `Edit ${pointer.filePath} so the store key is a registered store id, or remove it.`,
        resolution: { state: 'broken', origin: 'declared' },
      }
    );
  }

  if (pointer.value === undefined) {
    return makeRoot(nearestRoot, 'nearest');
  }

  try {
    const resolved = await resolveStoreRoot(pointer.value, globalDataDir, 'declared');
    return { ...resolved, declaredFrom: nearestRoot };
  } catch (error) {
    if (error instanceof RootSelectionError) {
      // Rewrap with the declaration origin. The unknown-store fix is
      // reshaped for the actual mistake: the user declared a pointer,
      // they did not pass --store.
      const declarationFix =
        error.diagnostic.code === 'unknown_store'
          ? `Register the store (openspec store register <path> --id ${pointer.value}) or edit ${pointer.filePath} to name a registered store.`
          : error.diagnostic.fix;
      throw new RootSelectionError(
        `Declared in ${pointer.filePath}: ${error.message}`,
        error.diagnostic.code,
        {
          ...(error.diagnostic.target ? { target: error.diagnostic.target } : {}),
          ...(declarationFix ? { fix: declarationFix } : {}),
          resolution: { state: 'broken', origin: 'declared' },
        }
      );
    }
    throw error;
  }
}

/**
 * The machine-level fallback: the global `defaultStore` resolved as a root,
 * with its own provenance (`global_default`) so JSON surfaces can tell a
 * machine-wide default from a repo's `store:` pointer. Mirrors the
 * declared-pointer catch — a stale or unregistered id degrades to the
 * underlying error, reshaped to point at clearing the global default
 * rather than passing --store.
 */
async function resolveDefaultStoreRoot(
  id: string,
  globalDataDir?: string
): Promise<ResolvedOpenSpecRoot> {
  try {
    return await resolveStoreRoot(id, globalDataDir, 'global_default');
  } catch (error) {
    if (error instanceof RootSelectionError) {
      const staleFix =
        error.diagnostic.code === 'unknown_store' ||
        error.diagnostic.code === 'no_registered_stores'
          ? `Register the store (openspec store register <path> --id ${id}) or clear the stale global default (openspec config unset defaultStore).`
          : error.diagnostic.fix;
      throw new RootSelectionError(
        `Global defaultStore '${id}': ${error.message}`,
        error.diagnostic.code,
        {
          ...(error.diagnostic.target ? { target: error.diagnostic.target } : {}),
          ...(staleFix ? { fix: staleFix } : {}),
          resolution: { state: 'broken', origin: 'global_default' },
        }
      );
    }
    throw error;
  }
}

/**
 * Git-remote store suggestion (#2076): the registered store whose id matches
 * this repo's origin name, or null. Only ever named in the no-root error, never
 * selected: a basename is not enough authority to redirect writes, because
 * `company-a/api` and `company-b/api` both match a store called `api`.
 */
async function suggestStoreFromGitRemote(
  startPath: string,
  registeredIds: string[]
): Promise<string | null> {
  // `git -C <path>` needs a directory; a file entry path would make the probe
  // fail. canonicalDirectory resolves that.
  const url = await gitOriginUrl(canonicalDirectory(startPath));
  if (!url) return null;

  const repoName = repoNameFromGitUrl(url);
  if (!repoName) return null;

  const candidateId = toKebabCase(repoName);
  if (!candidateId || !isKebabId(candidateId)) return null;

  return registeredIds.includes(candidateId) ? candidateId : null;
}

/**
 * Resolve the OpenSpec root for a command, in precedence order: `--store <id>`,
 * the nearest local `openspec/` directory, the global `defaultStore`, then the
 * registered-store hint (which names a store matching the repo's origin, if
 * any) or an implicit root.
 */
export async function resolveOpenSpecRoot(
  options: ResolveOpenSpecRootOptions = {}
): Promise<ResolvedOpenSpecRoot> {
  if (options.storePath !== undefined) {
    throw new RootSelectionError(
      '--store-path is not supported. Use --root <path> to target a directory directly, or register it with openspec store register <path> and select it with --store <id>.',
      'store_path_not_supported',
      {
        target: 'store.id',
        fix: 'Rerun with --root <path>, or register the path with openspec store register <path> and rerun with --store <id>.',
        resolution: { state: 'broken', origin: 'store' },
      }
    );
  }

  if (options.root !== undefined && options.store !== undefined) {
    throw new RootSelectionError(
      '--root and --store cannot be used together.',
      'conflicting_root_selectors',
      {
        target: 'openspec.root',
        fix: 'Pass either --root <path> or --store <id>, not both.',
        resolution: { state: 'broken', origin: 'root' },
      }
    );
  }

  if (options.root !== undefined) {
    return resolveExplicitPathRoot(options.root, options.globalDataDir);
  }

  if (options.store !== undefined) {
    return resolveStoreRoot(options.store, options.globalDataDir);
  }

  const startPath = options.startPath ?? process.cwd();
  const nearestRoot = findQualifyingRootSync(startPath);
  if (nearestRoot) {
    return resolveNearestOrDeclaredRoot(nearestRoot, options.globalDataDir);
  }

  // Machine-level fallback: a global defaultStore is consulted only after
  // --root/--store, the nearest local root, and project-level pointers have all
  // failed to resolve — it changes the failure path, never the precedence.
  const defaultStore = getGlobalConfig().defaultStore;
  if (defaultStore) {
    return resolveDefaultStoreRoot(defaultStore, options.globalDataDir);
  }

  let registry;
  try {
    registry = await readStoreRegistryState(
      options.globalDataDir ? { globalDataDir: options.globalDataDir } : {}
    );
  } catch (error) {
    fromStoreError(error, { state: 'broken', origin: 'registry' });
  }
  const registeredIds = registry
    ? listStoreRegistryEntries(registry).map((entry) => entry.id)
    : [];

  if (registeredIds.length > 0) {
    // Only spawn git on this failure path: a repo whose origin name matches a
    // registered store gets that store suggested, never selected.
    const suggested = await suggestStoreFromGitRemote(startPath, registeredIds);
    if (suggested) {
      throw new RootSelectionError(
        `No OpenSpec root found in the current directory or its ancestors. This repo's origin name matches the registered store "${suggested}". To use it, rerun with --store ${suggested}, or add "store: ${suggested}" to openspec/config.yaml so every command here uses it.`,
        'no_root_with_registered_stores',
        {
          target: 'openspec.root',
          fix: `Rerun with --store ${suggested}, or add "store: ${suggested}" to openspec/config.yaml.`,
          resolution: { state: 'unconfigured', origin: 'none' },
        }
      );
    }
    throw new RootSelectionError(
      `No OpenSpec root found in the current directory or its ancestors. Registered stores: ${registeredIds.join(', ')}. Pass --store <id> to use one, or run openspec init to create a local root.`,
      'no_root_with_registered_stores',
      {
        target: 'openspec.root',
        fix: `Rerun with --store <id> (registered: ${registeredIds.join(', ')}) or run openspec init.`,
        resolution: { state: 'unconfigured', origin: 'none' },
      }
    );
  }

  if (options.allowImplicitRoot === false) {
    throw new RootSelectionError(
      'No OpenSpec root found from the current directory.',
      'no_openspec_root',
      {
        target: 'openspec.root',
        fix: 'Run openspec init to create a root here.',
        resolution: { state: 'unconfigured', origin: 'none' },
      }
    );
  }

  return makeRoot(canonicalDirectory(startPath), 'implicit');
}

// -----------------------------------------------------------------------------
// Output helpers
// -----------------------------------------------------------------------------

export interface RootOutput {
  path: string;
  source: OpenSpecRootSource;
  store_id?: string;
}

export function toRootOutput(root: ResolvedOpenSpecRoot): RootOutput {
  return {
    path: root.path,
    source: root.source,
    ...(root.storeId ? { store_id: root.storeId } : {}),
  };
}

/**
 * True when the resolved root is associated with a registered store
 * (`--store`, declared pointer, global default, or `--root` matching a store /
 * its linked Git worktree).
 */
export function isStoreSelectedRoot(
  root: ResolvedOpenSpecRoot
): root is ResolvedOpenSpecRoot & { storeId: string } {
  return root.storeId !== undefined;
}

/**
 * True when commands should treat this root as non-local for path formatting
 * and cwd-only hint suppression (`--store`, declared/default store, or `--root`).
 */
export function isNonLocalRoot(root: ResolvedOpenSpecRoot): boolean {
  return root.source === 'root' || isStoreSelectedRoot(root);
}

/**
 * The project on the current path whose `store:` pointer names `storeId`,
 * as a canonical path (the root walk resolves aliases). Null when the
 * nearest root is a real planning root or points at a different store.
 */
export function findDeclaringProjectRoot(
  storeId: string,
  startPath: string = process.cwd()
): string | null {
  const nearestRoot = findQualifyingRootSync(startPath);
  if (!nearestRoot) {
    return null;
  }
  const { hasPlanningShape, pointer } = classifyOpenSpecDir(nearestRoot);
  if (hasPlanningShape || pointer.value !== storeId) {
    return null;
  }
  return nearestRoot;
}

/**
 * True when the resolved root lives outside the caller's current directory tree
 * (an external store, or an explicit `--root <path>` pointing to another
 * repository or Git worktree).
 */
export function isExternalRoot(
  root: ResolvedOpenSpecRoot,
  startPath: string = process.cwd()
): boolean {
  if (root.source === 'store' || root.source === 'declared' || root.source === 'global_default') {
    return true;
  }
  if (root.source === 'root') {
    const cwd = canonicalDirectory(startPath);
    const rel = path.relative(root.path, cwd);
    return (
      rel === '..' ||
      rel.startsWith(`..${path.sep}`) ||
      path.isAbsolute(rel)
    );
  }
  return false;
}

/**
 * Human-mode verification signal for an explicitly selected or external root.
 * Written to stderr so raw-Markdown and agent-consumed stdout payloads stay clean.
 */
export function emitStoreRootBanner(root: ResolvedOpenSpecRoot): void {
  if (root.source === 'root') {
    console.error(`Using OpenSpec root: ${root.path}`);
    return;
  }
  if (isStoreSelectedRoot(root)) {
    console.error(`Using OpenSpec root: ${root.storeId} (${root.path})`);
  }
}

function formatFlagPath(targetPath: string): string {
  if (process.platform === 'win32') {
    if (!/[\s"'`&|<>^%()]/.test(targetPath)) {
      return targetPath;
    }
    return targetPath.includes('"') ? JSON.stringify(targetPath) : `"${targetPath}"`;
  }
  if (!/[\s"'`$()&;|<>?*[\]!\\]/.test(targetPath)) {
    return targetPath;
  }
  return `'${targetPath.replace(/'/g, "'\\''")}'`;
}

/**
 * The CLI selector flag needed to target this exact resolved root again:
 * `--root <path>` when selected by explicit path, `--store <id>` when selected
 * as a store, or empty string for local roots.
 */
export function formatRootSelectorFlag(root: ResolvedOpenSpecRoot): string {
  if (root.source === 'root') {
    return `--root ${formatFlagPath(root.path)}`;
  }
  if (isStoreSelectedRoot(root)) {
    return `--store ${root.storeId}`;
  }
  return '';
}

/**
 * Keeps follow-up command hints inside the selected root: appends `--root <path>`
 * or `--store <id>` when targeting a non-local root.
 */
export function withStoreFlag(root: ResolvedOpenSpecRoot, command: string): string {
  const flag = formatRootSelectorFlag(root);
  return flag ? `${command} ${flag}` : command;
}

/**
 * Compatibility bridge for workflow code that still expects a PlanningHome.
 * The planning home is always repo-shaped.
 */
export function toPlanningHome(root: ResolvedOpenSpecRoot): PlanningHome {
  return {
    kind: 'repo',
    root: root.path,
    changesDir: root.changesDir,
    defaultSchema: root.defaultSchema,
  };
}

/**
 * CLI adapter shared by the supported commands. In JSON mode a resolution
 * failure is reported as a machine-readable payload on stdout (no human prose
 * or blank lines) with a non-zero exit code; the caller must return when this
 * resolves to null. In human mode the error propagates to the command's
 * standard error handling so message text and exit behavior stay consistent.
 */
export async function resolveRootForCommand(
  selector: StoreSelectorOptions,
  output: {
    json?: boolean;
    failurePayload?: Record<string, unknown>;
    /** Commands that require an existing root set this to false. */
    allowImplicitRoot?: boolean;
  } = {}
): Promise<ResolvedOpenSpecRoot | null> {
  try {
    const root = await resolveOpenSpecRoot({
      ...(selector.root !== undefined ? { root: selector.root } : {}),
      ...(selector.store !== undefined ? { store: selector.store } : {}),
      ...(selector.storePath !== undefined ? { storePath: selector.storePath } : {}),
      ...(output.allowImplicitRoot !== undefined
        ? { allowImplicitRoot: output.allowImplicitRoot }
        : {}),
    });

    // Emitted at resolution time so the banner survives command failures
    // that happen after the root was successfully selected.
    if (!output.json) {
      emitStoreRootBanner(root);
    }

    return root;
  } catch (error) {
    if (output.json && isRootSelectionError(error)) {
      console.log(
        JSON.stringify(
          {
            ...(output.failurePayload ?? {}),
            ...(error.resolution ? { resolution: error.resolution } : {}),
            status: [error.diagnostic],
          },
          null,
          2
        )
      );
      process.exitCode = 1;
      return null;
    }

    throw error;
  }
}
