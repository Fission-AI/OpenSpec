/**
 * Dedicated store checkout bindings.
 *
 * A project that declares `store: { id, checkout: dedicated }` resolves its
 * store to a checkout bound to that project directory, not to the registered
 * one. The binding is local state: it lives in `openspec/.local/`, a folder
 * that ignores itself, so it is never committed and needs no .gitignore edit.
 *
 * One file, written only by `openspec store bind`:
 * `<project>/openspec/.local/store-checkout.yaml` holds the checkout this
 * project directory uses, plus the project directory it was made for, so a
 * copied or moved directory cannot silently reuse it.
 */
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

import { FileSystemUtils } from '../../utils/file-system.js';
import { writeFileAtomically } from '../file-state.js';

const fs = nodeFs.promises;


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

export function getLocalStateDir(root: string): string {
  return path.join(root, 'openspec', '.local');
}

export function getStoreCheckoutBindingPath(projectRoot: string): string {
  return path.join(getLocalStateDir(projectRoot), 'store-checkout.yaml');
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
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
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
    return { kind: 'unreadable', filePath, problem: (error as Error).message };
  }
}

/** The local state folder ignores itself, so nothing in it is ever committed. */
async function ensureLocalStateDir(root: string): Promise<string> {
  const dir = getLocalStateDir(root);
  await FileSystemUtils.createDirectory(dir);
  const ignorePath = path.join(dir, '.gitignore');
  try {
    await fs.writeFile(ignorePath, '*\n', { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw error;
    }
  }
  return dir;
}

export async function writeStoreCheckoutBinding(
  projectRoot: string,
  binding: StoreCheckoutBinding
): Promise<string> {
  await ensureLocalStateDir(projectRoot);
  const filePath = getStoreCheckoutBindingPath(projectRoot);
  await writeFileAtomically(filePath, stringifyYaml({ version: 1, ...binding }));
  return filePath;
}

export async function removeStoreCheckoutBinding(projectRoot: string): Promise<boolean> {
  try {
    await fs.unlink(getStoreCheckoutBindingPath(projectRoot));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
