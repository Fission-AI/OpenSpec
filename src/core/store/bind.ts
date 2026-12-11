/**
 * `openspec store bind` and `openspec store unbind`.
 *
 * OpenSpec validates and records which checkout a project directory uses. It
 * never creates, moves, or deletes the checkout: the agent or other tooling
 * does all Git work.
 */
import * as nodeFs from 'node:fs';
import * as path from 'node:path';

import { FileSystemUtils } from '../../utils/file-system.js';
import { classifyOpenSpecDir } from '../project-config.js';
import {
  assertNotNestedGitCheckout,
  canonicalDirectory,
  findQualifyingRootSync,
  inspectRegisteredStore,
  readRegisteredCheckout,
  type RegisteredStoreInspection,
} from '../root-selection.js';
import {
  findNestedGitCheckoutSync,
  readStoreCheckoutBindingSync,
  removeStoreCheckoutBinding,
  writeStoreCheckoutBinding,
} from './binding.js';
import { StoreError } from './errors.js';
import type { StorePathOptions } from './foundation.js';

const TARGET = 'store.checkout';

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

function findProject(cwd: string): string {
  const project = findQualifyingRootSync(cwd);
  if (!project) {
    throw new StoreError(
      'No project that declares a store was found from the current directory.',
      'store_bind_no_project',
      {
        target: TARGET,
        fix: 'Run this from inside a project whose openspec/config.yaml declares a store.',
      }
    );
  }
  return project;
}

/** The project that declares a dedicated store, found from any subfolder. */
function requireDedicatedProject(cwd: string): { root: string; storeId: string } {
  const root = findProject(cwd);
  const { hasPlanningShape, pointer } = classifyOpenSpecDir(root);
  if (hasPlanningShape) {
    throw new StoreError(
      `${root} is itself an OpenSpec root, so it has no store checkout to bind.`,
      'store_bind_not_a_pointer_project',
      {
        target: TARGET,
        fix: 'Run this from a project whose openspec/config.yaml declares a store.',
      }
    );
  }
  if (pointer.value === undefined || pointer.checkout !== 'dedicated') {
    const configPath = pointer.filePath ?? path.join(root, 'openspec', 'config.yaml');
    throw new StoreError(
      `${configPath} does not declare a store with checkout: dedicated, so there is nothing to bind.`,
      'store_bind_not_dedicated',
      {
        target: TARGET,
        fix: `Declare the store as a map with "checkout: dedicated" in ${configPath}, or keep using the registered checkout.`,
      }
    );
  }
  return { root, storeId: pointer.value };
}

function describeInspectionProblem(
  inspection: Exclude<RegisteredStoreInspection, { kind: 'ok' }>
): string {
  switch (inspection.kind) {
    case 'metadata_missing':
      return `it has no store metadata at ${inspection.metadataPath}`;
    case 'metadata_id_mismatch':
      return `it is a checkout of store '${inspection.actualId}'`;
    case 'unhealthy_root':
      return inspection.problems.replace(/\.$/, '');
    case 'metadata_error':
      return (inspection.error as Error).message.replace(/\.$/, '');
  }
}

export async function bindStoreCheckout(
  input: BindStoreCheckoutInput
): Promise<BindStoreCheckoutResult> {
  const cwd = input.cwd ?? process.cwd();
  const project = requireDedicatedProject(cwd);
  assertNotNestedGitCheckout(cwd, project.root, project.storeId);

  // A relative path is relative to where the command ran, not the project root.
  const resolvedTarget = path.resolve(cwd, input.targetPath);
  if (!nodeFs.existsSync(resolvedTarget)) {
    throw new StoreError(`${resolvedTarget} does not exist.`, 'store_bind_path_missing', {
      target: TARGET,
      fix: 'Create the checkout first, then bind it.',
    });
  }

  const inspection = await inspectRegisteredStore(project.storeId, resolvedTarget);
  if (inspection.kind !== 'ok') {
    throw new StoreError(
      `${resolvedTarget} is not a healthy checkout of store '${project.storeId}': ${describeInspectionProblem(inspection)}.`,
      'store_bind_not_a_checkout',
      { target: TARGET, fix: `Bind a checkout of the ${project.storeId} repository.` }
    );
  }
  const target = inspection.canonicalRoot;

  // The registered checkout is the shared one this setting exists to keep
  // project directories out of. Registration itself is optional.
  const registered = await readRegisteredCheckout(project.storeId, input.globalDataDir);
  if (registered?.path === target) {
    throw new StoreError(
      `${target} is the registered (shared) checkout of '${project.storeId}'. A project with checkout: dedicated cannot bind it.`,
      'store_bind_registered_checkout',
      {
        target: TARGET,
        fix: 'Create a new, separate checkout based on it and bind that. If you cannot, stop and tell the user.',
      }
    );
  }

  const wanted = { store: project.storeId, path: target, project: project.root };
  const result = { ...wanted, binding: '', changed: false };

  // Two project directories may bind one checkout: sharing on purpose is the
  // user's call, so nothing tracks who else bound it.
  let existing = readStoreCheckoutBindingSync(project.root);
  if (existing.kind === 'none') {
    try {
      return { ...result, binding: await writeStoreCheckoutBinding(project.root, wanted), changed: true };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
      // Another bind wrote first. Judge its binding like any existing one.
      existing = readStoreCheckoutBindingSync(project.root);
    }
  }
  if (
    existing.kind === 'ok' &&
    existing.binding.path === wanted.path &&
    existing.binding.project === wanted.project &&
    existing.binding.store === wanted.store
  ) {
    return { ...result, binding: existing.filePath };
  }
  const current = existing.kind === 'ok' ? existing.binding.path : existing.filePath;
  throw new StoreError(
    `This directory already has a store checkout binding (${current}).`,
    'store_bind_already_bound',
    {
      target: TARGET,
      fix: 'Stop and tell the user. To switch checkouts on purpose, run openspec store unbind first.',
    }
  );
}

export interface UnbindStoreCheckoutResult {
  project: string;
  /** The checkout the removed binding named, when it could be read. */
  path: string | null;
  removed: boolean;
}

/**
 * Forgets the binding. Never deletes the checkout or anything in it. Works
 * whatever the config now says, so a project that went back to the shared
 * checkout can still clean up.
 */
export async function unbindStoreCheckout(
  input: { cwd?: string } = {}
): Promise<UnbindStoreCheckoutResult> {
  const cwd = input.cwd ?? process.cwd();
  const project = findProject(cwd);
  const nested = findNestedGitCheckoutSync(canonicalDirectory(cwd), project);
  if (nested) {
    throw new StoreError(
      `${nested} is a separate Git checkout inside ${project}. The binding in ${project} belongs to that directory, not this one.`,
      'store_checkout_project_mismatch',
      { target: TARGET, fix: `Run openspec store unbind from ${project} instead.` }
    );
  }
  const existing = readStoreCheckoutBindingSync(project);
  const removed = await removeStoreCheckoutBinding(project);
  return {
    project,
    path: existing.kind === 'ok' ? existing.binding.path : null,
    removed,
  };
}
