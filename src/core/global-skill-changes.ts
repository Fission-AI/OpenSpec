import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { skillFolderHash } from './skill-installer.js';
import type { UpdatePlanAction } from './update-plan.js';

export type GlobalSkillChange = {
  path: string;
  action: UpdatePlanAction;
  edit: 'clean' | 'edited' | 'unknown';
};

function displayPath(file: string): string {
  const relative = path.relative(os.homedir(), file);
  return (relative.startsWith('..') || path.isAbsolute(relative) ? file : `~/${relative}`).replaceAll('\\', '/');
}

// The installer replaces whole folders, including references and files that
// didn't ship with OpenSpec. Never follow a user's link or read a special file.
function readFolder(dir: string, files = new Map<string, string | undefined>(), prefix = '') {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    const key = prefix + entry.name;
    if (entry.isDirectory()) {
      readFolder(file, files, key + '/');
      continue;
    }
    try {
      files.set(key, entry.isFile() ? readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : undefined);
    } catch {
      files.set(key, undefined);
    }
  }
  return files;
}

/** Inspect one skill in every destination the installer will replace together. */
export function globalSkillChanges(input: {
  name: string;
  shared: string;
  directories: ReadonlySet<string>;
  released: ReadonlyMap<string, string>;
  installedHash: unknown;
  remove: boolean;
  force?: boolean;
}): GlobalSkillChange[] {
  const { name, shared, directories, released, installedHash, remove, force } = input;
  const known = typeof installedHash === 'string' && /^[0-9a-f]{40}$/.test(installedHash);
  const sameRelease = known && skillFolderHash(released) === installedHash;
  const canonical = path.join(shared, name);
  const changes: GlobalSkillChange[] = [];
  let needed = remove || force;
  for (const dir of directories) {
    const folder = path.join(dir, name);
    const spot = displayPath(folder);
    const stats = lstatSync(folder, { throwIfNoEntry: false });
    if (!stats && remove) continue;
    if (dir !== shared && stats?.isSymbolicLink()) {
      try {
        if (path.resolve(dir, readlinkSync(folder)) === canonical || realpathSync(folder) === realpathSync(canonical)) {
          if (remove) changes.push({ path: spot, action: 'delete', edit: 'clean' });
          continue;
        }
      } catch {
        // A dangling link isn't proof that the link is ours.
      }
    }
    if (!stats && dir !== shared) {
      changes.push({ path: spot, action: 'add', edit: 'clean' });
      needed = true;
      continue;
    }
    if (stats && !stats.isDirectory()) {
      changes.push({ path: spot, action: remove ? 'delete' : 'update', edit: 'unknown' });
      needed = true;
      continue;
    }
    const files = stats ? readFolder(folder) : new Map<string, string | undefined>();
    // A previous release can differ from this one without any user edits.
    // The install record is a Git tree hash, not a per-file baseline.
    const pristine = known && !sameRelease && ![...files.values()].includes(undefined) &&
      skillFolderHash(files as Map<string, string>) === installedHash;
    for (const file of new Set([...files.keys(), ...released.keys()])) {
      const exists = files.has(file);
      const wanted = !remove && released.has(file);
      if (!exists && !wanted) continue;
      const matches = released.has(file) && files.get(file) === released.get(file);
      if (wanted && !matches) needed = true;
      if (wanted && matches && !force) continue;
      changes.push({
        path: `${spot}/${file}`,
        action: !exists ? 'add' : wanted ? 'update' : 'delete',
        edit: !exists || matches || pristine ? 'clean' : sameRelease && files.get(file) !== undefined ? 'edited' : 'unknown',
      });
    }
  }
  // A personal file beside an otherwise current skill doesn't trigger a refresh.
  return needed ? changes : [];
}
