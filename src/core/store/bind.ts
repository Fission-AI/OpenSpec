/**
 * `openspec store bind` and `unbind`.
 *
 * OpenSpec validates and records which checkout a project directory uses. It
 * never creates the checkout: the agent or other tooling does all Git work.
 */
import * as nodeFs from 'node:fs';
import * as path from 'node:path';

import { FileSystemUtils } from '../../utils/file-system.js';
import { classifyOpenSpecDir } from '../project-config.js';
import { findRepoPlanningRootSync } from '../planning-home.js';
import { inspectRegisteredStore } from '../root-selection.js';
import {
  readStoreCheckoutBindingSync,
  removeStoreCheckoutBinding,
  writeStoreCheckoutBinding,
} from './binding.js';
import { StoreError } from './errors.js';
import { listStoreRegistryEntries, readStoreRegistryState, type StorePathOptions } from './foundation.js';
import { getStoreRootForBackend } from './registry.js';

export interface BindStoreCheckoutInput extends StorePathOptions {
  targetPath: string;
  cwd?: string;
}

export interface BindStoreCheckoutResult {
  store: string;
  project: string;
  path: string;
  binding: string;
  changed: boolean;
}

interface DeclaringProject {
  root: string;
  storeId: string;
  configPath: string;
}

/** The project that declares a dedicated store, found from any subfolder. */
function findDedicatedProject(cwd: string): DeclaringProject {
  let candidate = findRepoPlanningRootSync(cwd);
  while (candidate) {
    const { hasPlanningShape, pointer } = classifyOpenSpecDir(candidate);
    if (hasPlanningShape) {
      throw new StoreError(
        `${candidate} is itself an OpenSpec root, so it has no store checkout to bind.`,
        'store_bind_not_a_pointer_project',
        { target: 'store.checkout', fix: 'Run this from a project whose openspec/config.yaml declares a store.' }
      );
    }
    if (pointer.filePath) {
      if (pointer.malformed || pointer.value === undefined || pointer.checkout !== 'dedicated') {
        throw new StoreError(
          `${pointer.filePath} does not declare a store with checkout: dedicated, so there is nothing to bind.`,
          'store_bind_not_dedicated',
          {
            target: 'store.checkout',
            fix: `Declare the store as a map with "checkout: dedicated" in ${pointer.filePath}, or use the registered checkout as today.`,
          }
        );
      }
      return { root: candidate, storeId: pointer.value, configPath: pointer.filePath };
    }
    const parent = path.dirname(candidate);
    if (parent === candidate) break;
    candidate = findRepoPlanningRootSync(parent);
  }
  throw new StoreError(
    'No project that declares a store was found from the current directory.',
    'store_bind_no_project',
    { target: 'store.checkout', fix: 'Run this from inside a project whose openspec/config.yaml declares a store.' }
  );
}

export async function bindStoreCheckout(
  input: BindStoreCheckoutInput
): Promise<BindStoreCheckoutResult> {
  const cwd = input.cwd ?? process.cwd();
  const project = findDedicatedProject(cwd);
  const resolvedTarget = path.resolve(cwd, input.targetPath);

  if (!nodeFs.existsSync(resolvedTarget)) {
    throw new StoreError(`${resolvedTarget} does not exist.`, 'store_bind_path_missing', {
      target: 'store.checkout',
      fix: 'Create the checkout first, then bind it.',
    });
  }
  const target = FileSystemUtils.canonicalizeExistingPath(resolvedTarget);

  const inspection = await inspectRegisteredStore(project.storeId, target);
  if (inspection.kind !== 'ok') {
    const problem =
      inspection.kind === 'metadata_missing'
        ? `it has no store metadata at ${inspection.metadataPath}`
        : inspection.kind === 'metadata_id_mismatch'
          ? `it is a checkout of store '${inspection.actualId}'`
          : inspection.kind === 'unhealthy_root'
            ? inspection.problems
            : (inspection.error as Error).message;
    throw new StoreError(
      `${target} is not a healthy checkout of store '${project.storeId}': ${problem}.`,
      'store_bind_not_a_checkout',
      { target: 'store.checkout', fix: `Bind a checkout of the ${project.storeId} repository.` }
    );
  }

  // Registration is optional: a fresh machine or CI job may have only the two
  // checkouts. When the store is registered, that checkout is the shared one
  // this setting exists to keep project directories out of.
  const registry = await readStoreRegistryState(
    input.globalDataDir ? { globalDataDir: input.globalDataDir } : {}
  ).catch(() => null);
  const registered = registry
    ? listStoreRegistryEntries(registry).find((entry) => entry.id === project.storeId)
    : undefined;
  if (
    registered &&
    FileSystemUtils.canonicalizeExistingPath(getStoreRootForBackend(registered.backend)) === target
  ) {
    throw new StoreError(
      `${target} is the registered (shared) checkout of '${project.storeId}'. A project with checkout: dedicated cannot bind it.`,
      'store_bind_registered_checkout',
      {
        target: 'store.checkout',
        fix: 'Create a new, separate checkout based on it and bind that. If you cannot, stop and tell the user.',
      }
    );
  }

  const existing = readStoreCheckoutBindingSync(project.root);
  const alreadyThis =
    existing.kind === 'ok' &&
    existing.binding.path === target &&
    existing.binding.project === project.root &&
    existing.binding.store === project.storeId;
  if (existing.kind !== 'none' && !alreadyThis) {
    const current = existing.kind === 'ok' ? existing.binding.path : existing.filePath;
    throw new StoreError(
      `This directory already has a store checkout binding (${current}).`,
      'store_bind_already_bound',
      {
        target: 'store.checkout',
        fix: 'Stop and tell the user. To switch checkouts on purpose, run openspec store unbind first.',
      }
    );
  }

  // Whether two project directories may share one checkout is the user's
  // call: OpenSpec does not track who else bound it.
  const binding = alreadyThis
    ? existing.filePath
    : await writeStoreCheckoutBinding(project.root, {
        store: project.storeId,
        path: target,
        project: project.root,
      });

  return { store: project.storeId, project: project.root, path: target, binding, changed: !alreadyThis };
}

export interface UnbindStoreCheckoutResult {
  project: string;
  path: string | null;
  removed: boolean;
}

/** Forgets the binding. Never deletes the checkout or anything in it. */
export async function unbindStoreCheckout(
  input: { cwd?: string } = {}
): Promise<UnbindStoreCheckoutResult> {
  const project = findDedicatedProject(input.cwd ?? process.cwd());
  const existing = readStoreCheckoutBindingSync(project.root);
  const boundPath = existing.kind === 'ok' ? existing.binding.path : null;
  const removed = await removeStoreCheckoutBinding(project.root);
  return { project: project.root, path: boundPath, removed };
}
