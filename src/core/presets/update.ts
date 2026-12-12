/** Moves linked presets to their repos' latest commits, for `openspec preset update`. */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isScalar } from 'yaml';

import { configFilePath, editPresetLinks, isSameRepo } from './add.js';
import { checkPreset } from './check.js';
import { getLatestCommit, getPresetCollection } from './download.js';
import { cannotEdit } from './edit-yaml.js';
import { isPresetError, PresetError } from './errors.js';
import { diffFolders } from './git.js';
import { isRepoLink, readPresetLinks, resolvePresetLinks, type RepoPresetLink } from './links.js';
import { readPreset } from './preset.js';

export interface UpdatedPresets {
  repo: string;
  from: string;
  /** Same as `from` if the link was already up to date. */
  to: string;
  presets: string[];
  /**
   * What changed in the linked presets, or why that's not known. `changed`
   * has the presets that changed, or whose schema did.
   */
  changes: { diff: string; changed: string[] } | { unknown: string };
}

/**
 * Updates one linked repo, or all of them if `repo` isn't given.
 *
 * @throws PresetError, and leaves config.yaml unchanged, if any can't be updated
 */
export async function updatePresets(
  projectRoot: string,
  repo?: string,
  onDownload?: (repo: string) => void
): Promise<UpdatedPresets[]> {
  const links = readPresetLinks(projectRoot);
  const linked = links.filter(isRepoLink);
  const chosen = repo === undefined ? linked : linked.filter((link) => isSameRepo(link.repo, repo));
  if (repo !== undefined && chosen.length === 0) {
    throw new PresetError("This project doesn't link that repo.", 'preset_not_linked', {
      target: 'preset',
      fix:
        linked.length > 0
          ? `Use one of the repos it links: ${linked.map((link) => link.repo).join(', ')}`
          : `It doesn't link any repos. Link one with: openspec preset add <preset> <repo>`,
    });
  }

  const updates = new Map<RepoPresetLink, UpdatedPresets>();
  for (const link of chosen) {
    updates.set(link, await planUpdate(link, projectRoot, onDownload));
  }

  if ([...updates.values()].some(({ from, to }) => from !== to)) {
    editPresetLinks(projectRoot, (list, doc) => {
      const filePath = configFilePath(projectRoot);
      if (!isDeepStrictEqual(resolvePresetLinks(doc.toJS()?.presets, filePath), links)) {
        throw new PresetError(
          `${filePath} changed while OpenSpec was updating its presets.`,
          'preset_config_changed',
          { fix: 'Run the command again.' }
        );
      }
      for (const [link, { to }] of updates) {
        const sha: unknown = list.items[links.indexOf(link)]?.get('sha', true);
        if (!isScalar(sha)) {
          throw cannotEdit(configFilePath(projectRoot));
        }
        sha.value = to;
      }
    });
  }
  return [...updates.values()];
}

async function planUpdate(
  link: RepoPresetLink,
  projectRoot: string,
  onDownload?: (repo: string) => void
): Promise<UpdatedPresets> {
  const { repo, sha: from, use: presets } = link;
  const to = await getLatestCommit(repo);
  if (from === to) {
    return { repo, from, to, presets, changes: { diff: '', changed: [] } };
  }

  const download = (sha: string) =>
    getPresetCollection(repo, sha, { onDownload: () => onDownload?.(repo) });
  const newDir = await download(to);
  for (const name of presets) {
    try {
      checkPreset(name, { name: repo, dir: newDir, downloaded: true }, projectRoot);
    } catch (error) {
      throw isPresetError(error) ? cannotUpdate(link, to, error, projectRoot) : error;
    }
  }

  let changes: UpdatedPresets['changes'];
  try {
    changes = await showChanges(await download(from), newDir, repo, presets);
  } catch (error) {
    changes = { unknown: error instanceof Error ? error.message : String(error) };
  }
  return { repo, from, to, presets, changes };
}

function cannotUpdate(
  { repo, sha }: RepoPresetLink,
  latest: string,
  { message, diagnostic }: PresetError,
  projectRoot: string
): PresetError {
  return new PresetError(
    `Couldn't update ${repo} from ${sha} to ${latest}: ${message}`,
    diagnostic.code,
    {
      target: 'preset',
      fix:
        diagnostic.code === 'preset_lifecycle_conflict'
          ? diagnostic.fix
          : `Fix the preset in that repo, or remove it from presets in ${configFilePath(projectRoot)}.`,
    }
  );
}

/** Compares two versions of some presets and the schemas they use. */
async function showChanges(
  oldDir: string,
  newDir: string,
  repo: string,
  presets: string[]
): Promise<{ diff: string; changed: string[] }> {
  const files = new Set<string>();
  const filesOf = new Map<string, Set<string>>();
  for (const name of presets) {
    const own = new Set([path.join('presets', `${name}.yaml`)]);
    filesOf.set(name, own);
    for (const dir of [oldDir, newDir]) {
      try {
        const preset = readPreset(name, { name: repo, dir, downloaded: true });
        const schemaDir = path.relative(dir, preset.schema.dir);
        if (!schemaDir.startsWith('..') && !path.isAbsolute(schemaDir)) {
          own.add(schemaDir);
        }
      } catch {
        // The old version isn't valid. Its preset file can still be compared.
      }
    }
    own.forEach((file) => files.add(file));
  }

  // Copied, so that the diff has only these files, with short names.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-preset-'));
  try {
    for (const [label, dir] of [['old', oldDir], ['new', newDir]]) {
      fs.mkdirSync(path.join(temp, label));
      for (const file of files) {
        if (fs.existsSync(path.join(dir, file))) {
          fs.cpSync(path.join(dir, file), path.join(temp, label, file), {
            recursive: true,
            verbatimSymlinks: true,
          });
        }
      }
    }
    const diff = readable(await diffFolders(temp, 'old', 'new'));
    const isChanged = (file: string) =>
      !isSame(path.join(temp, 'old', file), path.join(temp, 'new', file));
    const changed = presets.filter((name) => [...filesOf.get(name)!].some(isChanged));
    return { diff, changed };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/** Whether two files, links or folders have the same content. */
function isSame(a: string, b: string): boolean {
  const [first, second] = [a, b].map((file) => fs.lstatSync(file, { throwIfNoEntry: false }));
  if (!first || !second) {
    return !first && !second;
  }
  if (first.isDirectory() || second.isDirectory()) {
    if (!first.isDirectory() || !second.isDirectory()) {
      return false;
    }
    const names = new Set([...fs.readdirSync(a), ...fs.readdirSync(b)]);
    return [...names].every((name) => isSame(path.join(a, name), path.join(b, name)));
  }
  if (first.isSymbolicLink() || second.isSymbolicLink()) {
    return (
      first.isSymbolicLink() && second.isSymbolicLink() && fs.readlinkSync(a) === fs.readlinkSync(b)
    );
  }
  return fs.readFileSync(a).equals(fs.readFileSync(b));
}

/** Shows invisible characters as "?", so that a preset can't hide its changes with them. */
function readable(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/(?![\n\t])[\p{Cc}\p{Cf}]/gu, '?');
}
