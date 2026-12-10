/**
 * Strict reader for the `presets` list in openspec/config.yaml.
 *
 * `readProjectConfig` ignores fields it can't understand, with a warning.
 * Ignoring a bad entry here would drop a team's rules from every change, so
 * this reader stops with an error instead.
 */

import { readFileSync } from 'node:fs';
import * as path from 'node:path';

import { isKebabId, KEBAB_ID_DESCRIPTION } from '../id.js';
import { parseConfigYaml, resolveConfigFilePath } from '../project-config.js';
import { PresetError } from './errors.js';
import { repoUrlProblem } from './git.js';

/** Presets linked from a git repo, at one commit. */
export interface RepoPresetLink {
  repo: string;
  sha: string;
  use: string[];
}

/** Presets linked from a folder on this machine. */
export interface FolderPresetLink {
  path: string;
  use: string[];
}

/** One entry in the `presets` list: one preset collection, and the presets used from it. */
export type PresetLink = RepoPresetLink | FolderPresetLink;

const LINK_KEYS = ['repo', 'sha', 'path', 'use'];
const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
/** Finds a top-level `presets` key in a file that isn't valid YAML. */
const PRESETS_KEY = /^(['"]?)presets\1\s*:/m;

export function isRepoLink(link: PresetLink): link is RepoPresetLink {
  return 'repo' in link;
}

/** How messages name a link's preset collection. */
export function presetCollectionName(link: PresetLink): string {
  return isRepoLink(link) ? link.repo : link.path;
}

/** The presets a project links, in the order config.yaml lists them. */
export function readPresetLinks(projectRoot: string): PresetLink[] {
  const filePath = resolveConfigFilePath(projectRoot);
  if (filePath === null) {
    return [];
  }

  let content: string;
  try {
    content = readFileSync(filePath, 'utf-8');
  } catch {
    return []; // readProjectConfig warns about a file it can't read.
  }

  let raw: unknown;
  try {
    raw = parseConfigYaml(content);
  } catch (error) {
    // readProjectConfig warns and carries on, which would drop the presets.
    if (!PRESETS_KEY.test(content)) {
      return [];
    }
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
    throw new PresetError(
      `Couldn't read presets from ${filePath}: ${reason}`,
      'preset_link_invalid',
      { target: 'config.presets', fix: `Fix the YAML in ${filePath}.` }
    );
  }

  return isPlainObject(raw) ? parsePresetLinks(raw.presets, filePath) : [];
}

/** Checks the value of `presets`. `filePath` is only for messages. */
export function parsePresetLinks(raw: unknown, filePath: string): PresetLink[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new PresetError(`presets in ${filePath} must be a list.`, 'preset_link_invalid', {
      target: 'config.presets',
      fix: 'Start each entry under presets with "- repo:" or "- path:".',
    });
  }

  const links = raw.map((entry, index) => parsePresetLink(entry, index, filePath));

  const linkedFrom = new Map<string, PresetLink>();
  for (const link of links) {
    for (const name of link.use) {
      const other = linkedFrom.get(name);
      if (other) {
        throw new PresetError(
          `${filePath} links two presets named '${name}': one from ${presetCollectionName(other)} and one from ${presetCollectionName(link)}.`,
          'preset_name_conflict',
          { target: 'config.presets', fix: `Remove '${name}' from one of them.` }
        );
      }
      linkedFrom.set(name, link);
    }
  }
  return links;
}

function parsePresetLink(entry: unknown, index: number, filePath: string): PresetLink {
  const at = `presets[${index}] in ${filePath}`;
  const fail = (problem: string, fix: string): never => {
    throw new PresetError(`${at} ${problem}`, 'preset_link_invalid', {
      target: `config.presets[${index}]`,
      fix,
    });
  };

  if (!isPlainObject(entry)) {
    return fail(
      "isn't a preset collection.",
      'Set either repo and sha, or path, and list the presets to link in use.'
    );
  }

  const { repo, sha, path: folder } = entry;
  if (repo !== undefined && folder !== undefined) {
    return fail(
      'sets both repo and path.',
      'Keep repo and sha to link from a git repo, or path to link from a local folder.'
    );
  }
  const unknownKeys = Object.keys(entry).filter((key) => !LINK_KEYS.includes(key));
  if (unknownKeys.length > 0) {
    return fail(
      `has ${unknownKeys.length === 1 ? 'an unknown field' : 'unknown fields'}: ${unknownKeys.join(', ')}.`,
      `Use only ${LINK_KEYS.join(', ')}.`
    );
  }

  if (repo !== undefined) {
    if (typeof repo !== 'string' || repo.trim().length === 0) {
      return fail('needs a git repository URL in repo.', 'Set repo to an HTTPS or SSH URL.');
    }
    // Checked first, because other errors can name the URL.
    const urlProblem = repoUrlProblem(repo.trim());
    if (urlProblem) {
      return fail(urlProblem.problem, urlProblem.fix);
    }
    if (typeof sha !== 'string' || !FULL_SHA.test(sha)) {
      return fail(
        'needs the full hash of a commit in sha.',
        'Set sha to all 40 characters of the commit hash, in quotes if it has only digits.'
      );
    }
    return { repo: repo.trim(), sha: sha.toLowerCase(), use: parseUse(entry.use, fail) };
  }

  if (folder !== undefined) {
    if (typeof folder !== 'string' || folder.trim().length === 0) {
      return fail('needs a folder in path.', "Set path to the folder's absolute path.");
    }
    if (sha !== undefined) {
      return fail('sets sha with path.', 'Remove sha. It only works with repo.');
    }
    // An absolute path from either platform passes, so that a teammate's
    // Windows path reads as missing on a Mac, rather than as relative.
    if (!path.posix.isAbsolute(folder) && !path.win32.isAbsolute(folder)) {
      return fail(
        `has a relative path: ${folder}. The path must be absolute.`,
        "Set path to the folder's absolute path."
      );
    }
    return { path: folder, use: parseUse(entry.use, fail) };
  }

  return fail(
    "doesn't say where its presets are.",
    'Set repo and sha to link from a git repo, or path to link from a local folder.'
  );
}

function parseUse(use: unknown, fail: (problem: string, fix: string) => never): string[] {
  if (!Array.isArray(use) || use.length === 0) {
    return fail("doesn't list any presets in use.", 'List at least one preset, such as use: [my-preset].');
  }
  const names: string[] = [];
  for (const name of use) {
    if (typeof name !== 'string' || !isKebabId(name)) {
      return fail(
        `lists '${String(name)}' in use. A preset's name ${KEBAB_ID_DESCRIPTION}.`,
        'Use the name of a file in the preset collection\'s presets folder, without ".yaml".'
      );
    }
    if (names.includes(name)) {
      return fail(`lists '${name}' twice in use.`, 'List each preset once.');
    }
    names.push(name);
  }
  return names;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
