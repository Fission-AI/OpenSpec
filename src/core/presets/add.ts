/** Links presets from a repo or a local folder, for `openspec preset add`. */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isMap, isScalar, isSeq, parseDocument, YAMLSeq, type Document, type YAMLMap } from 'yaml';

import { FileSystemUtils } from '../../utils/file-system.js';
import { isKebabId, KEBAB_ID_DESCRIPTION } from '../id.js';
import { readProjectConfig, resolveConfigFilePath } from '../project-config.js';
import { checkPreset } from './check.js';
import { getLatestCommit, getPresetCollection } from './download.js';
import { cannotEdit, changeSettings, settingText } from './edit-yaml.js';
import { PresetError } from './errors.js';
import { repoUrlProblem } from './git.js';
import {
  folderLinkPath,
  isRepoLink,
  presetCollectionName,
  readPresetLinks,
  resolvePresetLinks,
  type FolderPresetLink,
  type PresetLink,
} from './links.js';
import { isDirectory } from './project.js';

/** Where presets are linked from. */
type Source = { repo: string } | { path: string };

export interface AddedPresets {
  added: string[];
  alreadyLinked: string[];
  /** The repo URL or path they're linked from. */
  from: string;
  sha?: string;
  /** Local links that were replaced by a link to the repo. */
  replaced: Array<{ name: string; path: string }>;
  /** Set if new changes now use a preset by default, rather than a schema. */
  newDefault?: { preset: string; insteadOf: string };
}

/** @throws PresetError, and leaves config.yaml unchanged, if any preset can't be linked */
export async function addPresets(
  projectRoot: string,
  presets: string[],
  repoOrPath: string,
  onDownload?: (repo: string) => void
): Promise<AddedPresets> {
  const names = [...new Set(presets)];
  for (const name of names) {
    assertPresetName(name);
  }
  const source = findSource(repoOrPath);
  const links = readPresetLinks(projectRoot);
  const configPath = configFilePath(projectRoot);

  const added: string[] = [];
  const replacing = new Map<string, FolderPresetLink>();
  for (const name of names) {
    const link = links.find(({ use }) => use.includes(name));
    if (link && isFrom(link, source)) {
      continue;
    }
    if (link) {
      if (isRepoLink(link) || !('repo' in source)) {
        throw alreadyLinkedError(name, link, source, configPath);
      }
      replacing.set(name, link);
    }
    added.push(name);
  }

  const existing = links.find((link) => isFrom(link, source));
  const link: PresetLink = existing
    ? { ...existing, use: added }
    : 'repo' in source
      ? { ...source, sha: await getLatestCommit(source.repo), use: added }
      : { ...source, use: added };
  const result: AddedPresets = {
    added,
    alreadyLinked: names.filter((name) => !added.includes(name)),
    from: presetCollectionName(link),
    ...(isRepoLink(link) ? { sha: link.sha } : {}),
    replaced: [...replacing].map(([name, { path: folder }]) => ({ name, path: folder })),
  };
  if (added.length === 0) {
    return result;
  }

  const dir = isRepoLink(link)
    ? await getPresetCollection(link.repo, link.sha, { onDownload: () => onDownload?.(link.repo) })
    : link.path;
  for (const name of added) {
    try {
      checkPreset(name, { name: result.from, dir, downloaded: isRepoLink(link) }, projectRoot);
    } catch (error) {
      // The project stays at the commit it links, which might be older than the preset.
      if (existing && isRepoLink(existing) && isMissingPreset(error)) {
        throw new PresetError(
          `There's no preset named '${name}' in ${existing.repo} at the commit this project links.`,
          'preset_not_found',
          {
            target: 'preset',
            fix: `If the preset is newer than that commit, run "openspec preset update", then this command again. Otherwise, check the name.`,
          }
        );
      }
      throw error;
    }
  }

  // config.yaml keeps a relative path relative.
  const written = isRepoLink(link)
    ? link
    : { path: folderLinkPath(configPath, repoOrPath), use: link.use };
  editPresetLinks(projectRoot, (list, doc) => {
    let current: unknown;
    try {
      current = doc.toJS()?.presets;
    } catch {
      throw cannotEdit(configPath); // For example, it uses an anchor from another setting.
    }
    if (!isDeepStrictEqual(resolvePresetLinks(current, configPath), links)) {
      throw new PresetError(
        `${configPath} changed while OpenSpec was adding its presets.`,
        'preset_config_changed',
        { fix: 'Run the command again.' }
      );
    }
    addToList(list, doc, configPath, links, written, existing, replacing);
  });
  if (links.length === 0) {
    const schema = readProjectConfig(projectRoot)?.schema ?? 'spec-driven';
    result.newDefault = { preset: added[0], insteadOf: schema };
  }
  return result;
}

/** Edits the `presets` list in config.yaml, creating it if needed. */
export function editPresetLinks(
  projectRoot: string,
  edit: (list: YAMLSeq<YAMLMap>, doc: Document) => void
): void {
  const { filePath, text } = planConfigEdit(projectRoot, edit);
  writeFile(filePath, text);
}

/**
 * What config.yaml would be after an edit to its `presets` list.
 *
 * @param remove - Other settings to remove
 */
export function planConfigEdit(
  projectRoot: string,
  edit: (list: YAMLSeq<YAMLMap>, doc: Document) => void,
  remove: string[] = []
): { filePath: string; text: string } {
  const filePath = configFilePath(projectRoot);
  const source = readConfig(filePath);
  const doc: Document = parseDocument(settingText(filePath, source, 'presets') ?? '');
  let list = doc.get('presets', true);
  if (list === undefined || (isScalar(list) && list.value === null)) {
    list = new YAMLSeq();
    doc.set('presets', list);
  } else if (!isSeq(list)) {
    throw cannotEdit(filePath); // For example, an alias.
  }
  const presets = list as YAMLSeq<YAMLMap>;
  if (presets.items.length === 0) {
    presets.flow = false;
  }
  edit(presets, doc);
  let text: string;
  try {
    text = doc.toString({ lineWidth: 0, flowCollectionPadding: false });
  } catch {
    throw cannotEdit(filePath); // For example, it uses an anchor from another setting.
  }
  const removed = Object.fromEntries(remove.map((key) => [key, null]));
  return { filePath, text: changeSettings(filePath, source, { ...removed, presets: text }) };
}

export function writeFile(filePath: string, text: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text);
}

/** A link's `use` list. */
export function useList(entry: YAMLMap, filePath: string): YAMLSeq {
  const use: unknown = isMap(entry) ? entry.get('use', true) : undefined;
  // Names are compared as text, which an alias isn't.
  if (!isSeq(use) || !use.items.every((item) => isScalar(item))) {
    throw cannotEdit(filePath);
  }
  return use;
}

/** Where a project's config is, or would be. */
export function configFilePath(projectRoot: string): string {
  const filePath =
    resolveConfigFilePath(projectRoot) ?? path.join(projectRoot, 'openspec', 'config.yaml');
  FileSystemUtils.assertProjectArtifactPath(projectRoot, filePath);
  return filePath;
}

export function readConfig(filePath: string): string {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '';
}

/** Whether two repo URLs are for the same repo. */
export function isSameRepo(a: string, b: string): boolean {
  const normalize = (url: string) => url.trim().replace(/\/+$/, '').replace(/\.git$/, '');
  return normalize(a) === normalize(b);
}

/** Whether two paths are the same folder. */
export function isSameFolder(a: string, b: string): boolean {
  return FileSystemUtils.canonicalizeExistingPath(a) === FileSystemUtils.canonicalizeExistingPath(b);
}

export function assertPresetName(name: string): void {
  if (!isKebabId(name)) {
    throw new PresetError(
      `'${name}' can't be a preset's name. It ${KEBAB_ID_DESCRIPTION}.`,
      'preset_not_found',
      { target: 'preset', fix: 'Check the order of the arguments: presets go before the repo or path.' }
    );
  }
}

function isMissingPreset(error: unknown): boolean {
  return error instanceof PresetError && error.diagnostic.code === 'preset_not_found';
}

function findSource(repoOrPath: string): Source {
  const folder = path.resolve(repoOrPath);
  if (isDirectory(folder)) {
    return { path: folder };
  }
  if (repoUrlProblem(repoOrPath)) {
    // Doesn't repeat the URL, which might contain a password.
    throw new PresetError(
      "That isn't a folder on this machine, or a repo URL that OpenSpec can use.",
      'preset_link_invalid',
      {
        target: 'preset',
        fix: "Give the path of a folder, or a URL like https://github.com/acme/presets or git@github.com:acme/presets.git. An HTTPS URL can't include a username or password.",
      }
    );
  }
  return { repo: repoOrPath };
}

function isFrom(link: PresetLink, source: Source): boolean {
  return isRepoLink(link)
    ? 'repo' in source && isSameRepo(link.repo, source.repo)
    : 'path' in source && isSameFolder(link.path, source.path);
}

function alreadyLinkedError(
  name: string,
  link: PresetLink,
  source: Source,
  configPath: string
): PresetError {
  return new PresetError(
    `'${name}' is already linked from ${presetCollectionName(link)}.`,
    'preset_name_conflict',
    {
      target: 'preset',
      fix:
        'path' in source
          ? `To use the local folder instead, edit ${configPath} by hand.`
          : `To use this one instead, remove '${name}' from presets in ${configPath} first.`,
    }
  );
}

/** Adds a link's presets to the `presets` list, in place of any local links to them. */
function addToList(
  list: YAMLSeq<YAMLMap>,
  doc: Document,
  filePath: string,
  links: PresetLink[],
  link: PresetLink,
  existing: PresetLink | undefined,
  replacing: Map<string, FolderPresetLink>
): void {
  const entries = new Map(links.map((other, index) => [other, list.items[index]]));
  const replacedEntries = new Set<YAMLMap>();
  for (const [name, replaced] of replacing) {
    const entry = entries.get(replaced)!;
    const use = useList(entry, filePath);
    use.items = use.items.filter((item) => String(item) !== name);
    replacedEntries.add(entry);
  }

  let entry = existing && entries.get(existing);
  if (entry) {
    const use = useList(entry, filePath);
    link.use.forEach((name) => use.add(doc.createNode(name)));
  } else {
    entry = doc.createNode(link) as YAMLMap;
    useList(entry, filePath).flow = true;
    const [first] = replacedEntries;
    list.items.splice(first ? list.items.indexOf(first) + 1 : list.items.length, 0, entry);
  }

  for (const replaced of replacedEntries) {
    if (useList(replaced, filePath).items.length === 0) {
      entry.commentBefore ??= replaced.commentBefore;
      list.items.splice(list.items.indexOf(replaced), 1);
    }
  }

  // The first preset in the list is the default, so it must stay first.
  const defaultName = links[0]?.use[0];
  if (defaultName && replacing.has(defaultName)) {
    list.items = [entry, ...list.items.filter((other) => other !== entry)];
    const use = useList(entry, filePath);
    const isDefault = (item: unknown) => String(item) === defaultName;
    use.items = [...use.items.filter(isDefault), ...use.items.filter((item) => !isDefault(item))];
  }
}
