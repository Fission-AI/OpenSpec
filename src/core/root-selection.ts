/**
 * Shared OpenSpec root resolution for normal commands.
 *
 * Normal commands (`new change`, `status`, `instructions`, `list`, `show`,
 * `validate`, `archive`) resolve one OpenSpec root through this module:
 *
 * - `--store <id>` selects a store's root: the checkout the command is
 *   standing in, else the checkout bound to a dedicated project that declares
 *   the store, else the registered checkout.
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
 * `no_openspec_root`), plus the dedicated checkout codes
 * (`store_checkout_unbound`, `store_checkout_binding_invalid`,
 * `store_checkout_project_mismatch`).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { StoreError } from './store/errors.js';
import {
  getStoreMetadataDir,
  getStoreMetadataPath,
  listStoreRegistryEntries,
  readStoreRegistryState,
  readOptionalStoreMetadataState,
  validateStoreId,
} from './store/foundation.js';
import { getStoreRootForBackend } from './store/registry.js';
import {
  findNestedGitCheckoutSync,
  getLocalStateDir,
  readStoreCheckoutBindingSync,
} from './store/binding.js';
import { gitOriginUrl, repoNameFromGitUrl } from './store/git.js';
import { toKebabCase, isKebabId } from './id.js';
import { inspectOpenSpecRoot } from './openspec-root.js';
import { findRepoPlanningRootSync, type PlanningHome } from './planning-home.js';
import {
  classifyOpenSpecDir,
  storePointerFix,
  storePointerProblem,
  type StorePointerMalformed,
  type StorePointerRead,
} from './project-config.js';
import { getGlobalConfig } from './global-config.js';
import { isPresetError } from './presets/errors.js';
import { assertPointerLinksNoPresets, prepareLinkedPresets } from './presets/project.js';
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
  /** Set when the root is a dedicated checkout: the binding file that named it. */
  bindingPath?: string;
}

export type RootSelectionRecovery = 'agent' | 'user';

export interface RootSelectionDiagnostic {
  severity: 'error';
  code: string;
  message: string;
  target?: string;
  fix?: string;
  /**
   * Who carries out `fix`: `agent` means an agent may do it unasked and retry,
   * `user` means stop and report. Absent means no permission to act.
   */
  recovery?: RootSelectionRecovery;
}

export class RootSelectionError extends Error {
  readonly diagnostic: RootSelectionDiagnostic;

  constructor(
    message: string,
    code: string,
    options: {
      target?: string;
      fix?: string;
      recovery?: RootSelectionRecovery;
    } = {}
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

export function canonicalDirectory(startPath: string): string {
  const resolved = path.resolve(startPath);

  try {
    const stats = fs.statSync(resolved);
    const dir = stats.isDirectory() ? resolved : path.dirname(resolved);
    return FileSystemUtils.canonicalizeExistingPath(dir);
  } catch {
    return resolved;
  }
}

async function resolveStoreRoot(
  id: string,
  globalDataDir?: string,
  source: OpenSpecRootSource = 'store'
): Promise<ResolvedOpenSpecRoot> {
  try {
    validateStoreId(id);
  } catch (error) {
    fromStoreError(error);
  }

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

  const storeRoot = getStoreRootForBackend(entry.backend);
  const inspection = await inspectRegisteredStore(id, storeRoot);

  switch (inspection.kind) {
    case 'metadata_error':
      return fromStoreError(inspection.error);
    case 'metadata_missing_in_dir':
      throw new RootSelectionError(
        `Store '${id}' has a .openspec-store/ directory without ${inspection.metadataPath}; committed store metadata may have been deleted. ${doctorFix(id)}`,
        'store_identity_mismatch',
        { target: 'store.metadata', fix: doctorFix(id) }
      );
    case 'metadata_id_mismatch':
      throw new RootSelectionError(
        `Store '${id}' metadata id '${inspection.actualId}' does not match its registered id. ${doctorFix(id)}`,
        'store_identity_mismatch',
        { target: 'store.metadata', fix: doctorFix(id) }
      );
    case 'pointer_root':
      throw new RootSelectionError(
        inspection.malformed
          ? `Store '${id}' points at ${inspection.filePath}, which declares a malformed store: pointer (${storePointerProblem(inspection.malformed)}) rather than an OpenSpec root. ${doctorFix(id)}`
          : `Store '${id}' points at a config-only pointer repo (${inspection.filePath} declares store '${inspection.declaredStore}'), not an OpenSpec root. ${doctorFix(id)}`,
        inspection.malformed ? 'invalid_store_pointer' : 'store_root_pointer_declared',
        { target: 'store.pointer', fix: doctorFix(id) }
      );
    case 'unhealthy_root':
      throw new RootSelectionError(
        `Store '${id}' does not have a healthy OpenSpec root at ${storeRoot}: ${inspection.problems} ${doctorFix(id)}`,
        'unhealthy_store_root',
        { target: 'openspec.root', fix: doctorFix(id) }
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
 * The identity and root-health stages of registered-store resolution,
 * as a non-throwing result. `resolveStoreRoot` maps each failure kind
 * to its established error; the reference index assembler maps them to
 * warnings. One shared inspection path — never fork it.
 *
 * Identity guarantees:
 * - Committed (`.openspec-store/store.yaml` present): metadata must parse
 *   cleanly and `metadata.id` must equal the registered id (fail closed).
 * - Local alias (`.openspec-store/store.yaml` absent): allowed as long as
 *   the path is a healthy non-pointer OpenSpec root; if `store.yaml` later
 *   appears with a mismatched id or invalid syntax, resolution fails closed.
 */
export type RegisteredStoreInspection =
  | { kind: 'ok'; canonicalRoot: string; identity: 'committed' | 'local_alias' }
  | { kind: 'metadata_error'; error: unknown }
  | { kind: 'metadata_missing_in_dir'; metadataPath: string }
  | { kind: 'metadata_id_mismatch'; actualId: string }
  | {
      kind: 'pointer_root';
      filePath: string;
      declaredStore?: string;
      malformed?: 'unparseable' | 'non_string';
    }
  | { kind: 'unhealthy_root'; problems: string };

export async function inspectRegisteredStore(
  id: string,
  storeRoot: string
): Promise<RegisteredStoreInspection> {
  // Committed identity failures win before root-health diagnostics.
  let metadata;
  try {
    metadata = await readOptionalStoreMetadataState(storeRoot);
  } catch (error) {
    return { kind: 'metadata_error', error };
  }

  // A leftover `.openspec-store/` directory without `store.yaml` indicates
  // deleted/broken committed metadata rather than an ordinary alias-only root.
  if (!metadata) {
    try {
      if (fs.statSync(getStoreMetadataDir(storeRoot)).isDirectory()) {
        return {
          kind: 'metadata_missing_in_dir',
          metadataPath: getStoreMetadataPath(storeRoot),
        };
      }
    } catch {
      // No `.openspec-store/` directory — normal alias-only root.
    }
  }

  if (metadata && metadata.id !== id) {
    return { kind: 'metadata_id_mismatch', actualId: metadata.id };
  }

  const inspection = await inspectOpenSpecRoot(storeRoot);
  if (!inspection.healthy) {
    const problems =
      inspection.diagnostics.map((diagnostic) => diagnostic.message).join(' ') ||
      'OpenSpec root is missing or incomplete.';
    return { kind: 'unhealthy_root', problems };
  }

  const { hasPlanningShape, pointer } = classifyOpenSpecDir(storeRoot);
  if (
    !hasPlanningShape &&
    pointer.filePath !== null &&
    (pointer.value !== undefined || pointer.malformed !== undefined)
  ) {
    return {
      kind: 'pointer_root',
      filePath: pointer.filePath,
      ...(pointer.value !== undefined ? { declaredStore: pointer.value } : {}),
      ...(pointer.malformed ? { malformed: pointer.malformed } : {}),
    };
  }

  return {
    kind: 'ok',
    canonicalRoot: FileSystemUtils.canonicalizeExistingPath(storeRoot),
    identity: metadata ? 'committed' : 'local_alias',
  };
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
    const parent = path.dirname(candidate);
    if (parent === candidate) {
      return null;
    }
    candidate = findRepoPlanningRootSync(parent);
  }
  return null;
}

/**
 * The registered checkout of a store and its remote, or null when the store
 * is not registered (registration is optional for dedicated checkouts). A
 * registry that cannot be read throws: bind uses this to refuse the shared
 * checkout, and a failed check is not an absent registration.
 */
export async function readRegisteredCheckout(
  id: string,
  globalDataDir?: string
): Promise<{ path: string; remote?: string } | null> {
  let registry;
  try {
    registry = await readStoreRegistryState(globalDataDir ? { globalDataDir } : {});
  } catch (error) {
    fromStoreError(error);
  }
  const entry = registry
    ? listStoreRegistryEntries(registry).find((candidate) => candidate.id === id)
    : undefined;
  if (!entry) {
    return null;
  }
  const registeredPath = FileSystemUtils.canonicalizeExistingPath(
    getStoreRootForBackend(entry.backend)
  );
  const remote =
    entry.backend.remote ??
    (await readOptionalStoreMetadataState(registeredPath).catch(() => null))?.remote;
  return { path: registeredPath, ...(remote ? { remote } : {}) };
}

/**
 * A command that runs in a nested Git checkout (worktree, clone, submodule)
 * with no openspec/ of its own must not use the enclosing project's binding:
 * that binding belongs to a different checkout of the code.
 */
export function assertNotNestedGitCheckout(startPath: string, projectRoot: string): void {
  const nested = findNestedGitCheckoutSync(canonicalDirectory(startPath), projectRoot);
  if (nested) {
    throw new RootSelectionError(
      `${nested} is a separate Git checkout inside ${projectRoot} and has no openspec/config.yaml of its own. The store checkout bound to ${projectRoot} belongs to that directory, not this one.`,
      'store_checkout_project_mismatch',
      {
        target: 'store.checkout',
        fix: 'Bring openspec/config.yaml into this checkout (for example by updating its branch), then rerun.',
        recovery: 'user',
      }
    );
  }
}

/**
 * `store: { id, checkout: dedicated }`: the store resolves to the checkout
 * bound to this project directory, never to the registered one. No binding
 * and a broken binding are different failures: an agent may create a checkout
 * for the first, but must stop on the second, because the old checkout may
 * hold uncommitted planning work.
 */
async function resolveDedicatedStoreRoot(
  projectRoot: string,
  id: string,
  startPath: string,
  globalDataDir?: string
): Promise<ResolvedOpenSpecRoot> {
  try {
    validateStoreId(id);
  } catch (error) {
    fromStoreError(error);
  }

  assertNotNestedGitCheckout(startPath, projectRoot);

  const read = readStoreCheckoutBindingSync(projectRoot);
  if (read.kind === 'none') {
    // The registered checkout is only a hint for the fix here.
    const registered = await readRegisteredCheckout(id, globalDataDir).catch(() => null);
    const base = registered
      ? ` You can base it on the registered checkout at ${registered.path}${
          registered.remote ? ` (remote: ${registered.remote})` : ''
        }, but that checkout itself cannot be bound.`
      : '';
    throw new RootSelectionError(
      `This project needs its own checkout of '${id}'.`,
      'store_checkout_unbound',
      {
        target: 'store.checkout',
        fix: `Create a new, separate checkout of the ${id} repository for this directory.${base} Do not reuse a checkout that already exists unless the user named it. If the user or project has not said where to put it, or you cannot write outside this project, clone it into ${path.join(getLocalStateDir(projectRoot), id)} (Git ignores that folder once bound). Then run: openspec store bind <new-path>. If you cannot create it, stop and tell the user.`,
        recovery: 'agent',
      }
    );
  }

  let problem: string;
  if (read.kind === 'unreadable') {
    problem = `the binding file ${read.filePath} cannot be read (${read.problem}).`;
  } else if (read.binding.store !== id) {
    problem = `the binding is for store '${read.binding.store}', but this project declares '${id}'.`;
  } else if (read.binding.project !== projectRoot) {
    problem = `the binding was made for ${read.binding.project}. This directory looks copied or moved.`;
  } else {
    const checkout = await checkStoreCheckout(id, read.binding.path);
    if ('root' in checkout) {
      return { ...makeRoot(checkout.root, 'declared', id), bindingPath: read.filePath };
    }
    problem = checkout.problem;
  }
  throw new RootSelectionError(
    `This project's store checkout is unavailable: ${problem}`,
    'store_checkout_binding_invalid',
    {
      target: 'store.checkout',
      fix: 'Stop and tell the user. Do not create a replacement checkout: the old one may hold uncommitted planning work. Once they confirm, run openspec store unbind, then openspec store bind <path>.',
      recovery: 'user',
    }
  );
}

/**
 * Whether `checkoutPath` is a healthy checkout of store `id`. Bind and
 * resolution share this, so a path bind accepts is one resolution accepts.
 */
export async function checkStoreCheckout(
  id: string,
  checkoutPath: string
): Promise<{ root: string } | { problem: string }> {
  if (!fs.existsSync(checkoutPath)) {
    return { problem: `${checkoutPath} does not exist.` };
  }
  const inspection = await inspectRegisteredStore(id, checkoutPath);
  switch (inspection.kind) {
    case 'ok':
      return { root: inspection.canonicalRoot };
    case 'metadata_missing':
      return { problem: `${checkoutPath} is not a store checkout (no ${inspection.metadataPath}).` };
    case 'metadata_id_mismatch':
      return { problem: `${checkoutPath} is a checkout of store '${inspection.actualId}'.` };
    case 'unhealthy_root':
      return { problem: `${checkoutPath} is not a healthy OpenSpec root: ${inspection.problems}` };
    case 'metadata_error':
      return {
        problem: `${checkoutPath} has unreadable store metadata: ${(inspection.error as Error).message}`,
      };
    default: {
      const unhandled: never = inspection;
      throw new Error(`Unhandled store inspection kind: ${JSON.stringify(unhandled)}`);
    }
  }
}

/**
 * The store checkout a command is standing in: the nearest ancestor carrying
 * store metadata, when it is a healthy checkout of this store. `--store <id>`
 * must use it rather than jump to the registered checkout (#2336), because
 * skills keep the flag on every follow-up command and sometimes run those
 * from inside the store.
 */
async function findEnclosingStoreCheckout(startPath: string, id: string): Promise<string | null> {
  let current = canonicalDirectory(startPath);
  while (true) {
    if (fs.existsSync(getStoreMetadataPath(current))) {
      const inspection = await inspectRegisteredStore(id, current);
      return inspection.kind === 'ok' ? inspection.canonicalRoot : null;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

/**
 * Resolves the store a config-only project declares. Failures are rewrapped
 * with the declaration origin so the user knows which file asked for it.
 * Dedicated checkout failures pass through: they are about this directory's
 * checkout, not the declaration, and carry their own recovery.
 */
async function resolveDeclaredStoreRoot(
  projectRoot: string,
  pointer: StorePointerRead & { value: string },
  startPath: string,
  globalDataDir?: string
): Promise<ResolvedOpenSpecRoot> {
  try {
    if (pointer.checkout === 'dedicated') {
      return await resolveDedicatedStoreRoot(projectRoot, pointer.value, startPath, globalDataDir);
    }
    return await resolveStoreRoot(pointer.value, globalDataDir, 'declared');
  } catch (error) {
    if (error instanceof RootSelectionError && !error.diagnostic.recovery) {
      // The unknown-store fix is reshaped for the actual mistake: the user
      // declared a pointer, they did not pass --store.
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

function invalidStorePointerError(
  reason: StorePointerMalformed,
  filePath: string | null
): RootSelectionError {
  return new RootSelectionError(
    `Invalid store declaration in ${filePath}: ${storePointerProblem(reason)}.`,
    'invalid_store_pointer',
    {
      target: 'store.pointer',
      fix: storePointerFix(reason, filePath ?? 'openspec/config.yaml'),
    }
  );
}

async function resolveNearestOrDeclaredRoot(
  nearestRoot: string,
  startPath: string,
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
    throw invalidStorePointerError(pointer.malformed, pointer.filePath);
  }

  if (pointer.value === undefined) {
    return makeRoot(nearestRoot, 'nearest');
  }

  return resolveDeclaredStoreRoot(
    nearestRoot,
    { ...pointer, value: pointer.value },
    startPath,
    globalDataDir
  );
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
    // The flag names a store, not a checkout. Which checkout it means depends
    // on where the command runs: inside a checkout of that store, or inside a
    // project that requires a dedicated one. Only then the registered checkout.
    const enclosing = await findEnclosingStoreCheckout(startPath, options.store);
    if (enclosing) {
      return makeRoot(enclosing, 'store', options.store);
    }
    const project = findQualifyingRootSync(startPath);
    if (project) {
      const { hasPlanningShape, pointer } = classifyOpenSpecDir(project);
      if (!hasPlanningShape) {
        // A store declaration that cannot be read may have asked for a
        // dedicated checkout, so the flag must not reach the shared one past it.
        if (pointer.malformed) {
          throw invalidStorePointerError(pointer.malformed, pointer.filePath);
        }
        if (pointer.value === options.store && pointer.checkout === 'dedicated') {
          return resolveDeclaredStoreRoot(
            project,
            { ...pointer, value: pointer.value },
            startPath,
            options.globalDataDir
          );
        }
      }
    }
    return resolveStoreRoot(options.store, options.globalDataDir);
  }

  const nearestRoot = findQualifyingRootSync(startPath);
  if (nearestRoot) {
    return resolveNearestOrDeclaredRoot(nearestRoot, startPath, options.globalDataDir);
  }

  // Machine-level fallback: a global defaultStore is consulted only after
  // --store, the nearest local root, and project-level pointers have all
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
  /** Present when the root is a dedicated checkout: the binding file used. */
  binding?: string;
}

export function toRootOutput(root: ResolvedOpenSpecRoot): RootOutput {
  return {
    path: root.path,
    source: root.source,
    ...(root.storeId ? { store_id: root.storeId } : {}),
    ...(root.bindingPath ? { binding: root.bindingPath } : {}),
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
    if (root.bindingPath) {
      console.error(`Bound in: ${root.bindingPath}`);
    }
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
 * Gets the presets linked from a root ready, and stops if one can't be used.
 * A store's own config.yaml decides which presets are linked.
 */
export async function preparePresetsForRoot(
  root: ResolvedOpenSpecRoot,
  output: { json?: boolean } = {}
): Promise<void> {
  if (isStoreSelectedRoot(root)) {
    const pointerRoot = findDeclaringProjectRoot(root.storeId, process.cwd());
    if (pointerRoot) {
      assertPointerLinksNoPresets(pointerRoot, root.storeId);
    }
  }
  await prepareLinkedPresets(root.path, (repo) => {
    if (!output.json) {
      console.error(`Downloading the preset collection ${repo}...`);
    }
  });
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
    /** Commands that don't use presets, or that fix links to them, set this to false. */
    preparePresets?: boolean;
  } = {}
): Promise<ResolvedOpenSpecRoot | null> {
  let root: ResolvedOpenSpecRoot | undefined;
  try {
    root = await resolveOpenSpecRoot({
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

    if (output.preparePresets !== false) {
      await preparePresetsForRoot(root, output);
    }

    return root;
  } catch (error) {
    if (output.json && (isRootSelectionError(error) || isPresetError(error))) {
      const payload = output.failurePayload ?? {};
      console.log(
        JSON.stringify(
          {
            ...payload,
            // `root: null` tells agents that a project doesn't use OpenSpec,
            // so a preset error must not say it.
            ...(root && 'root' in payload ? { root: toRootOutput(root) } : {}),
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
