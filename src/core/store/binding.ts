/**
 * Dedicated store checkout bindings.
 *
 * A project that declares `store: { id, checkout: dedicated }` resolves its
 * store to a checkout bound to that project directory, not to the registered
 * one. The binding is local state: it lives in `openspec/.local/`, a folder
 * that ignores itself, so it is never committed and needs no .gitignore edit.
 *
 * The file records the project directory it was made for, so a copied or
 * moved directory cannot silently reuse another directory's checkout.
 * Only `openspec store bind` and `openspec store unbind` write it.
 */
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

import { FileSystemUtils } from '../../utils/file-system.js';

const fs = nodeFs.promises;

const LOCAL_STATE_DIR_NAME = '.local';
const BINDING_FILE_NAME = 'store-checkout.yaml';

export interface StoreCheckoutBinding {
  store: string;
  /** Canonical absolute path of the bound store checkout. */
  path: string;
  /** Canonical absolute path of the project directory the binding was made for. */
  project: string;
}

export type StoreCheckoutBindingRead =
  | { kind: 'none'; filePath: string }
  | { kind: 'unreadable'; filePath: string; problem: string }
  | { kind: 'ok'; filePath: string; binding: StoreCheckoutBinding };

export function getLocalStateDir(projectRoot: string): string {
  return path.join(projectRoot, 'openspec', LOCAL_STATE_DIR_NAME);
}

export function getStoreCheckoutBindingPath(projectRoot: string): string {
  return path.join(getLocalStateDir(projectRoot), BINDING_FILE_NAME);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function readStoreCheckoutBindingSync(projectRoot: string): StoreCheckoutBindingRead {
  const filePath = getStoreCheckoutBindingPath(projectRoot);
  let content: string;
  try {
    content = nodeFs.readFileSync(filePath, 'utf-8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // ENOTDIR: openspec/.local is a file, so no binding can exist under it.
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { kind: 'none', filePath };
    }
    return { kind: 'unreadable', filePath, problem: (error as Error).message };
  }

  try {
    const raw = parseYaml(content) as Record<string, unknown> | null;
    if (
      !raw ||
      typeof raw !== 'object' ||
      !isNonEmptyString(raw.store) ||
      !isNonEmptyString(raw.path) ||
      !isNonEmptyString(raw.project)
    ) {
      return { kind: 'unreadable', filePath, problem: 'it needs store, path, and project' };
    }
    return {
      kind: 'ok',
      filePath,
      binding: { store: raw.store, path: raw.path, project: raw.project },
    };
  } catch (error) {
    return { kind: 'unreadable', filePath, problem: (error as Error).message.split('\n')[0] };
  }
}

export async function writeStoreCheckoutBinding(
  projectRoot: string,
  binding: StoreCheckoutBinding
): Promise<string> {
  const dir = getLocalStateDir(projectRoot);
  await FileSystemUtils.createDirectory(dir);
  // The folder ignores itself, so the binding (and a checkout cloned beside
  // it) never shows up in the project's git status.
  try {
    await fs.writeFile(path.join(dir, '.gitignore'), '*\n', { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw error;
    }
  }
  // Exclusive create: a bind never replaces a binding, so of two binds at
  // once the second fails with EEXIST.
  const filePath = getStoreCheckoutBindingPath(projectRoot);
  await fs.writeFile(filePath, stringifyYaml({ version: 1, ...binding }), { flag: 'wx' });
  return filePath;
}

export async function removeStoreCheckoutBinding(projectRoot: string): Promise<boolean> {
  try {
    await fs.unlink(getStoreCheckoutBindingPath(projectRoot));
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return false;
    }
    throw error;
  }
}

/**
 * A `.git` entry strictly below the project root, on the way up from where the
 * command ran. It means the command ran in a separate Git checkout (a nested
 * worktree, clone, or submodule) that has no `openspec/` of its own, so the
 * config and binding found above belong to a different checkout. Both paths
 * must be canonical.
 */
export function findNestedGitCheckoutSync(startDir: string, projectRoot: string): string | null {
  let current = startDir;
  while (current !== projectRoot) {
    if (nodeFs.existsSync(path.join(current, '.git'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
  return null;
}
