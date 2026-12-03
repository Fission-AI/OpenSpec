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
  gitCheckedOutBranches,
  gitCurrentBranch,
  gitLocalBranchExists,
  gitOriginUrl,
  repoNameFromGitUrl,
} from './store/git.js';
import { toKebabCase, isKebabId } from './id.js';
import { inspectOpenSpecRoot } from './openspec-root.js';
import { findRepoPlanningRootSync, type PlanningHome } from './planning-home.js';
import {
  classifyOpenSpecDir,
  readDeclaredStorePaths,
  storePointerProblem,
  type DeclaredStorePath,
} from './project-config.js';
import { getGlobalConfig } from './global-config.js';
import { FileSystemUtils } from '../utils/file-system.js';

export type OpenSpecRootSource =
  | 'store'
  | 'declared'
  | 'global_default'
  | 'nearest'
  | 'implicit';

export interface StoreSelectorOptions {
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
  /** How the store id was turned into a directory. */
  storeLocation?: StoreLocation;
}

/**
 * Where a store id's checkout came from: a path the invoking project
 * declares, the store checkout the command was run inside, or the
 * machine-wide registry.
 */
export interface StoreLocation {
  source: 'project' | 'enclosing' | 'registry';
  /** Config file declaring the path (source 'project' only). */
  definedIn?: string;
  /** The declared path before symlinks are resolved (source 'project' only). */
  declaredPath?: string;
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

  constructor(
    message: string,
    code: string,
    options: { target?: string; fix?: string } = {}
  ) {
    super(message);
    this.name = 'RootSelectionError';
    this.diagnostic = {
      severity: 'error',
      code,
      message,
      ...options,
    };
  }
}

export function isRootSelectionError(error: unknown): error is RootSelectionError {
  return error instanceof RootSelectionError;
}

function fromStoreError(error: unknown): never {
  if (error instanceof StoreError) {
    throw new RootSelectionError(error.message, error.diagnostic.code, {
      ...(error.diagnostic.target ? { target: error.diagnostic.target } : {}),
      ...(error.diagnostic.fix ? { fix: error.diagnostic.fix } : {}),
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
  storeId?: string,
  storeLocation?: StoreLocation
): ResolvedOpenSpecRoot {
  return {
    path: rootPath,
    changesDir: path.join(rootPath, 'openspec', 'changes'),
    specsDir: path.join(rootPath, 'openspec', 'specs'),
    archiveDir: path.join(rootPath, 'openspec', 'changes', 'archive'),
    defaultSchema: 'spec-driven',
    source,
    ...(storeId ? { storeId } : {}),
    ...(storeLocation ? { storeLocation } : {}),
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

export type LocatedStorePath = DeclaredStorePath & { absolutePath: string };

async function registeredStoreRoot(id: string, globalDataDir?: string): Promise<string | null> {
  try {
    const registry = await readStoreRegistryState(globalDataDir ? { globalDataDir } : {});
    const entry = registry
      ? listStoreRegistryEntries(registry).find((candidate) => candidate.id === id)
      : undefined;
    return entry ? getStoreRootForBackend(entry.backend) : null;
  } catch {
    return null;
  }
}

/**
 * Every store path declared where the command runs. Two configs can declare
 * one: the nearest `openspec/` directory above `startPath`, and the store
 * that directory points at, because its config is the one the project's
 * commands read. Nothing above the nearest directory is consulted, and the
 * nearest directory wins on a duplicate id.
 */
export async function listDeclaredStorePaths(
  startPath: string,
  globalDataDir?: string
): Promise<LocatedStorePath[]> {
  const projectRoot = findQualifyingRootSync(startPath);
  if (!projectRoot) {
    return [];
  }
  const { hasPlanningShape, pointer } = classifyOpenSpecDir(projectRoot);
  const isPointer = !hasPlanningShape && pointer.value !== undefined;
  const located = readDeclaredStorePaths(projectRoot, { includePointer: isPointer }).map(
    (entry) => ({ ...entry, absolutePath: path.resolve(projectRoot, entry.path) })
  );
  if (!isPointer) {
    return located;
  }

  const pointedStoreRoot =
    pointer.path !== undefined
      ? path.resolve(projectRoot, pointer.path)
      : await registeredStoreRoot(pointer.value as string, globalDataDir);
  if (pointedStoreRoot) {
    for (const entry of readDeclaredStorePaths(pointedStoreRoot, { includePointer: false })) {
      if (!located.some((existing) => existing.id === entry.id)) {
        located.push({ ...entry, absolutePath: path.resolve(pointedStoreRoot, entry.path) });
      }
    }
  }
  return located;
}

async function findDeclaredStorePath(
  id: string,
  startPath: string,
  globalDataDir?: string
): Promise<LocatedStorePath | null> {
  const declared = await listDeclaredStorePaths(startPath, globalDataDir);
  return declared.find((entry) => entry.id === id) ?? null;
}

/** The nearest store checkout enclosing `startPath`, by its identity file. */
function findEnclosingStoreRoot(startPath: string): string | null {
  let current = canonicalDirectory(startPath);
  for (;;) {
    if (fs.existsSync(getStoreMetadataPath(current))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

const SHELL_INERT = /^[A-Za-z0-9@:/._~+-]+$/;

/** Quoted for the shell of the machine that will paste it. */
function shellQuote(value: string): string {
  if (SHELL_INERT.test(value)) {
    return value;
  }
  return process.platform === 'win32' ? `"${value}"` : `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * A pasteable way to put a checkout at the declared path. Built only when
 * resolution has already failed, so the registry read and Git probes never
 * run for a command that resolves.
 */
async function missingCheckoutFix(
  declared: LocatedStorePath,
  globalDataDir?: string
): Promise<string> {
  const target = shellQuote(declared.absolutePath);
  const registered = await registeredStoreRoot(declared.id, globalDataDir);
  if (registered) {
    // Match the project's branch when it has one. A branch the store already
    // has is checked out as it is, unless another worktree holds it: Git
    // refuses that, so the copy gets a branch named after the project too.
    // A detached project gets a detached copy.
    const projectDir = path.dirname(path.dirname(declared.definedIn));
    const branch = await gitCurrentBranch(projectDir);
    const source = `git -C ${shellQuote(registered)} worktree add`;
    if (!branch) {
      return `${source} --detach ${target}`;
    }
    if (!(await gitLocalBranchExists(registered, branch))) {
      return `${source} ${target} -b ${shellQuote(branch)}`;
    }
    if (!(await gitCheckedOutBranches(registered)).has(branch)) {
      return `${source} ${target} ${shellQuote(branch)}`;
    }
    const own = `${path.basename(projectDir)}-${branch}`;
    return (await gitLocalBranchExists(registered, own))
      ? `${source} --detach ${target}`
      : `${source} ${target} -b ${shellQuote(own)}`;
  }
  if (declared.remote && SHELL_INERT.test(declared.remote) && !declared.remote.startsWith('-')) {
    return `git clone -- ${declared.remote} ${target}`;
  }
  return `Put a checkout of store '${declared.id}' at ${declared.absolutePath}.`;
}

async function resolveStoreRoot(
  id: string,
  globalDataDir?: string,
  source: OpenSpecRootSource = 'store',
  startPath: string = process.cwd()
): Promise<ResolvedOpenSpecRoot> {
  try {
    validateStoreId(id);
  } catch (error) {
    fromStoreError(error);
  }

  // 1. A path the invoking project declares. It is the only place this
  //    project's commands may act for that id: a missing or wrong
  //    checkout is an error, never a reason to try the registry.
  const declared = await findDeclaredStorePath(id, startPath, globalDataDir);
  if (declared) {
    if (!fs.existsSync(declared.absolutePath)) {
      const fix = await missingCheckoutFix(declared, globalDataDir);
      throw new RootSelectionError(
        `Store '${id}' has no checkout at ${declared.absolutePath}, where ${declared.definedIn} places it. Nothing was written.`,
        'store_checkout_missing',
        { target: 'store.path', fix }
      );
    }
    return inspectAndMakeRoot(id, declared.absolutePath, source, {
      source: 'project',
      definedIn: declared.definedIn,
      declaredPath: declared.absolutePath,
    });
  }

  // 2. The store checkout the command was run inside (#1714). Naming the
  //    id of the checkout you are standing in never jumps to another one.
  const enclosing = findEnclosingStoreRoot(startPath);
  if (enclosing) {
    let enclosingId: string | undefined;
    try {
      enclosingId = (await readOptionalStoreMetadataState(enclosing))?.id;
    } catch (error) {
      fromStoreError(error);
    }
    if (enclosingId === id) {
      return inspectAndMakeRoot(id, enclosing, source, { source: 'enclosing' });
    }
  }

  // 3. The machine-wide registry.
  let registry;
  try {
    registry = await readStoreRegistryState(globalDataDir ? { globalDataDir } : {});
  } catch (error) {
    fromStoreError(error);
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
      }
    );
  }

  return inspectAndMakeRoot(id, getStoreRootForBackend(entry.backend), source, {
    source: 'registry',
  });
}

async function inspectAndMakeRoot(
  id: string,
  storeRoot: string,
  source: OpenSpecRootSource,
  storeLocation: StoreLocation
): Promise<ResolvedOpenSpecRoot> {
  const inspection = await inspectRegisteredStore(id, storeRoot);
  // The registry has `store doctor`; a declared or enclosing checkout is
  // fixed where it sits.
  const fix =
    storeLocation.source === 'registry'
      ? doctorFix(id)
      : storeLocation.source === 'project'
        ? `Put a checkout of store '${id}' at ${storeRoot}, or correct the path in ${storeLocation.definedIn}.`
        : `Repair the store checkout at ${storeRoot}.`;

  switch (inspection.kind) {
    case 'metadata_error':
      return fromStoreError(inspection.error);
    case 'metadata_missing':
      throw new RootSelectionError(
        `Store '${id}' is missing identity metadata at ${inspection.metadataPath}. ${fix}`,
        'store_identity_mismatch',
        { target: 'store.metadata', fix }
      );
    case 'metadata_id_mismatch':
      throw new RootSelectionError(
        storeLocation.source === 'registry'
          ? `Store '${id}' metadata id '${inspection.actualId}' does not match its registered id. ${fix}`
          : `${storeRoot} is a checkout of store '${inspection.actualId}', not '${id}'. ${fix}`,
        'store_identity_mismatch',
        { target: 'store.metadata', fix }
      );
    case 'unhealthy_root':
      throw new RootSelectionError(
        `Store '${id}' does not have a healthy OpenSpec root at ${storeRoot}: ${inspection.problems} ${fix}`,
        'unhealthy_store_root',
        { target: 'openspec.root', fix }
      );
    case 'ok':
      return makeRoot(inspection.canonicalRoot, source, id, storeLocation);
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
function findQualifyingRootSync(startPath: string): string | null {
  let candidate = findRepoPlanningRootSync(startPath);
  while (candidate) {
    const { hasPlanningShape, pointer } = classifyOpenSpecDir(candidate);
    if (hasPlanningShape || pointer.filePath) {
      return candidate;
    }
    const parent = path.dirname(candidate);
    if (parent === candidate) {
      return null;
    }
    candidate = findRepoPlanningRootSync(parent);
  }
  return null;
}

async function resolveNearestOrDeclaredRoot(
  nearestRoot: string,
  globalDataDir?: string,
  startPath: string = nearestRoot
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
      }
    );
  }

  if (pointer.value === undefined) {
    return makeRoot(nearestRoot, 'nearest');
  }

  try {
    return await resolveStoreRoot(pointer.value, globalDataDir, 'declared', startPath);
  } catch (error) {
    if (error instanceof RootSelectionError && error.diagnostic.target === 'store.path') {
      throw error; // Already names the declaring file.
    }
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
  globalDataDir?: string,
  startPath: string = process.cwd()
): Promise<ResolvedOpenSpecRoot> {
  try {
    return await resolveStoreRoot(id, globalDataDir, 'global_default', startPath);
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
      '--store-path is not supported. Register the path with openspec store register <path>, then select it with --store <id>.',
      'store_path_not_supported',
      {
        target: 'store.id',
        fix: 'openspec store register <path>, then rerun with --store <id>.',
      }
    );
  }

  const startPath = options.startPath ?? process.cwd();
  if (options.store !== undefined) {
    return resolveStoreRoot(options.store, options.globalDataDir, 'store', startPath);
  }

  const nearestRoot = findQualifyingRootSync(startPath);
  if (nearestRoot) {
    return resolveNearestOrDeclaredRoot(nearestRoot, options.globalDataDir, startPath);
  }

  // Machine-level fallback: a global defaultStore is consulted only after
  // --store, the nearest local root, and project-level pointers have all
  // failed to resolve — it changes the failure path, never the precedence.
  const defaultStore = getGlobalConfig().defaultStore;
  if (defaultStore) {
    return resolveDefaultStoreRoot(defaultStore, options.globalDataDir, startPath);
  }

  let registry;
  try {
    registry = await readStoreRegistryState(
      options.globalDataDir ? { globalDataDir: options.globalDataDir } : {}
    );
  } catch (error) {
    fromStoreError(error);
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
        }
      );
    }
    throw new RootSelectionError(
      `No OpenSpec root found in the current directory or its ancestors. Registered stores: ${registeredIds.join(', ')}. Pass --store <id> to use one, or run openspec init to create a local root.`,
      'no_root_with_registered_stores',
      {
        target: 'openspec.root',
        fix: `Rerun with --store <id> (registered: ${registeredIds.join(', ')}) or run openspec init.`,
      }
    );
  }

  if (options.allowImplicitRoot === false) {
    throw new RootSelectionError(
      'No OpenSpec root found from the current directory.',
      'no_openspec_root',
      { target: 'openspec.root', fix: 'Run openspec init to create a root here.' }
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
  store_location?: { source: 'project' | 'enclosing'; defined_in?: string };
}

export function toRootOutput(root: ResolvedOpenSpecRoot): RootOutput {
  return {
    path: root.path,
    source: root.source,
    ...(root.storeId ? { store_id: root.storeId } : {}),
    // The registry is the default source, so it is left unsaid.
    ...(root.storeLocation && root.storeLocation.source !== 'registry'
      ? {
          store_location: {
            source: root.storeLocation.source,
            ...(root.storeLocation.definedIn ? { defined_in: root.storeLocation.definedIn } : {}),
          },
        }
      : {}),
  };
}

/**
 * A store-selected root — explicit `--store`, a declared pointer, or the
 * global default. Cross-root behavior (absolute paths, --store hints,
 * suppressed noun-form suggestions) keys on this, never on `source` directly.
 */
export function isStoreSelectedRoot(
  root: ResolvedOpenSpecRoot
): root is ResolvedOpenSpecRoot & { storeId: string } {
  return root.storeId !== undefined;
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
 * Human-mode verification signal for a selected store. Written to stderr so
 * raw-Markdown and agent-consumed stdout payloads stay clean.
 */
export function emitStoreRootBanner(root: ResolvedOpenSpecRoot): void {
  if (isStoreSelectedRoot(root)) {
    console.error(`Using OpenSpec root: ${root.storeId} (${root.path})`);
  }
}

/**
 * Keeps follow-up command hints inside the selected store: a hint a user can
 * paste verbatim must carry `--store <id>` when a store was selected.
 */
export function withStoreFlag(root: ResolvedOpenSpecRoot, command: string): string {
  return isStoreSelectedRoot(root)
    ? `${command} --store ${root.storeId}`
    : command;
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
          { ...(output.failurePayload ?? {}), status: [error.diagnostic] },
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
