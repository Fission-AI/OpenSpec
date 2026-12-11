/** Moves a project's setup into a new preset, for `openspec preset extract`. */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse, stringify, type YAMLMap } from 'yaml';

import { METADATA_FILENAME } from '../../utils/change-metadata.js';
import { getActiveChangeIds } from '../../utils/item-discovery.js';
import {
  getPackageSchemasDir,
  getProjectSchemasDir,
  loadSchemaFromDir,
  resolveSchemaDir,
} from '../artifact-graph/resolver.js';
import { readLifecycleConfig } from '../lifecycle.js';
import { parseConfigYaml, readProjectConfig } from '../project-config.js';
import type { ResolvedOpenSpecRoot } from '../root-selection.js';
import {
  assertPresetName,
  configFilePath,
  isSameFolder,
  planConfigEdit,
  readConfig,
  useList,
  writeFile,
} from './add.js';
import { changeSettings, replaceSetting, settingText } from './edit-yaml.js';
import { PresetError } from './errors.js';
import { repoUrlProblem } from './git.js';
import { folderLinkPath, isRepoLink, readPresetLinks } from './links.js';
import { parsePresetSettings, readPreset } from './preset.js';
import { isDirectory } from './project.js';

const MOVED_SETTINGS = ['rules', 'operations', 'lifecycle'];

/** One write, and how to put back what was there before it. */
export interface ExtractStep {
  run: () => void;
  /** Safe to call even if `run` stopped partway. */
  undo: () => void;
  /** What `run` creates and `undo` deletes. Kept if an earlier undo fails. */
  creates?: string;
}

export interface ExtractPlan {
  /**
   * What to do, in order. Nothing is deleted until it's in its new place, so
   * no file is lost if OpenSpec is stopped partway. Run them with `runExtract`.
   */
  steps: ExtractStep[];
  folder: string;
  presetPath: string;
  /** Changes in progress that get the new preset. */
  updatedChanges: string[];
  movedSettings: string[];
  /** Changes in progress that lose the moved settings. */
  changesLosingSettings: string[];
}

/** Checks everything first, so that the steps only fail if a file can't be written. */
export async function planExtract(
  root: ResolvedOpenSpecRoot,
  name: string,
  folderArgument: string
): Promise<ExtractPlan> {
  assertPresetName(name);
  const folder = findFolder(folderArgument);
  const links = readPresetLinks(root.path);
  const presetPath = path.join(folder, 'presets', `${name}.yaml`);
  if (links.some(({ use }) => use.includes(name))) {
    throw taken(`This project already links a preset named '${name}'.`);
  }
  if (fs.existsSync(presetPath)) {
    throw taken(`There's already a preset named '${name}': ${presetPath}`);
  }

  const configPath = configFilePath(root.path);
  const config = readConfig(configPath);
  const moved = new Map<string, string>();
  for (const key of MOVED_SETTINGS) {
    const text = settingText(configPath, config, key);
    if (text !== null) {
      moved.set(key, text);
    }
  }

  const { rules, operations } = parseConfigYaml(config) ?? {};
  parsePresetSettings({ rules, operations }, (problem) => {
    throw new PresetError(`The project's settings aren't valid: ${problem}`, 'preset_invalid', {
      fix: `Fix ${configPath}.`,
    });
  });

  const schema = findDefaultSchema(root.path);
  const newSchemaDir = path.join(folder, 'schemas', schema.name);
  if (fs.existsSync(newSchemaDir)) {
    throw taken(
      `The preset would use the schema '${schema.name}', and there's already a schema with that name: ${newSchemaDir}`
    );
  }

  const lifecycle = readLifecycleConfig(root.path);
  if (lifecycle.status === 'invalid') {
    throw new PresetError(
      `The project's lifecycle actions aren't valid: ${lifecycle.issues.join(' ')}`,
      'preset_invalid',
      { fix: `Fix lifecycle in ${configPath}.` }
    );
  }
  const preset = changeSettings(presetPath, '', {
    schema: stringify({ schema: schema.name }),
    ...Object.fromEntries([...moved].map(([key, text]) => [key, text.replace(/\r\n/g, '\n')])),
  });

  const index = links.findIndex((link) => !isRepoLink(link) && isSameFolder(link.path, folder));
  const newConfig = planConfigEdit(
    root.path,
    (list, doc) => {
      if (index !== -1) {
        useList(list.items[index], configPath).add(doc.createNode(name));
        return;
      }
      const linkPath = folderLinkPath(configPath, folderArgument);
      const entry = doc.createNode({ path: linkPath, use: [name] }) as YAMLMap;
      useList(entry, configPath).flow = true;
      list.items.push(entry);
    },
    ['schema', ...moved.keys()]
  );

  const changes = await planChanges(root, schema.name, name);
  const remove = (target: string) =>
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  // Checked above: the preset and the schema's new folder don't exist yet, so
  // undoing these steps removes only what they made.
  const newFolders = [
    path.join(folder, 'schemas'),
    path.join(folder, 'presets'),
    folder,
  ].filter((dir) => !fs.existsSync(dir));
  return {
    steps: [
      { run: () => {}, undo: () => newFolders.forEach(removeIfEmpty) },
      ...(schema.source === 'built-in'
        ? []
        : [
            {
              run: () => copyFolder(schema.dir, newSchemaDir),
              undo: () => remove(newSchemaDir),
              creates: newSchemaDir,
            },
          ]),
      {
        run: () => {
          writeFile(presetPath, preset);
          readPreset(name, { name: folder, dir: folder, downloaded: false }); // Stops here if it isn't valid.
        },
        undo: () => remove(presetPath),
        creates: presetPath,
      },
      writeStep(newConfig.filePath, newConfig.text),
      ...changes.updated.map(({ filePath, text }) => writeStep(filePath, text)),
      ...(schema.source === 'project'
        ? [{ run: () => remove(schema.dir), undo: () => copyFolder(newSchemaDir, schema.dir) }]
        : []),
    ],
    folder,
    presetPath,
    updatedChanges: changes.updated.map((change) => change.name),
    movedSettings: [...moved.keys()],
    changesLosingSettings: moved.size > 0 ? changes.others : [],
  };
}

/**
 * Runs a plan's steps. If one fails, puts back everything the earlier ones
 * changed, so that the project isn't left half moved.
 *
 * @throws PresetError if a step fails
 */
export function runExtract(plan: ExtractPlan): void {
  const started: ExtractStep[] = [];
  try {
    for (const step of plan.steps) {
      started.push(step);
      step.run();
    }
  } catch (error) {
    const reason = sentence(error);
    const undoErrors: string[] = [];
    const kept: string[] = [];
    for (const step of started.reverse()) {
      // Once a file can't be put back, the new preset or schema might be the
      // only copy of what was moved, so it stays.
      if (undoErrors.length > 0 && step.creates) {
        kept.push(step.creates);
        continue;
      }
      try {
        step.undo();
      } catch (undoError) {
        undoErrors.push(sentence(undoError)); // Puts back the rest anyway.
      }
    }
    if (undoErrors.length > 0) {
      const keptText = kept.length > 0 ? ` Kept ${kept.join(' and ')}, so that nothing is lost.` : '';
      throw new PresetError(
        `Couldn't create the preset: ${reason} Then couldn't put everything back: ${undoErrors.join(' ')}${keptText}`,
        'preset_extract_incomplete',
        { fix: `Undo the rest by hand. Check ${plan.folder} and the project's openspec folder.` }
      );
    }
    throw new PresetError(
      `Couldn't create the preset: ${reason} Nothing was changed.`,
      'preset_extract_failed',
      { fix: 'Fix the problem, then run the command again.' }
    );
  }
}

/** What went wrong, ending with a period so that a sentence can follow it. */
function sentence(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.endsWith('.') ? message : `${message}.`;
}

/** Writes a file, and can put back what it replaced. */
function writeStep(filePath: string, text: string): ExtractStep {
  const before = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : null;
  return {
    run: () => writeFile(filePath, text),
    undo: () => {
      if (before === null) {
        fs.rmSync(filePath, { force: true });
      } else if (fs.readFileSync(filePath, 'utf-8') !== before) {
        // Only if it changed, because `run` might have failed on a file that can't be written.
        fs.writeFileSync(filePath, before);
      }
    },
  };
}

function removeIfEmpty(dir: string): void {
  try {
    fs.rmdirSync(dir);
  } catch {
    // It has files in it, or it was never made.
  }
}

function findFolder(folder: string): string {
  const dir = path.resolve(folder);
  if (!isDirectory(dir) && (fs.existsSync(dir) || repoUrlProblem(folder) === null)) {
    throw new PresetError('The preset collection must be a folder on this machine.', 'preset_link_invalid', {
      fix: 'Give the path of a folder. If it doesn\'t exist, OpenSpec creates it.',
    });
  }
  return dir;
}

function taken(problem: string): PresetError {
  return new PresetError(problem, 'preset_name_conflict', {
    fix: 'Use a different preset name or folder.',
  });
}

/** The project's default schema, and whose it is. */
function findDefaultSchema(projectRoot: string): {
  name: string;
  dir: string;
  source: 'project' | 'user' | 'built-in';
} {
  const name = (readProjectConfig(projectRoot)?.schema ?? 'spec-driven').replace(/\.ya?ml$/, '');
  let dir: string;
  try {
    dir = resolveSchemaDir(name, projectRoot);
    loadSchemaFromDir(dir);
  } catch (error) {
    throw new PresetError(
      `Can't use the project's default schema: ${error instanceof Error ? error.message : String(error)}`,
      'preset_invalid',
      { fix: `Fix schema in ${configFilePath(projectRoot)}.` }
    );
  }
  const parent = path.dirname(dir);
  const source =
    parent === getProjectSchemasDir(projectRoot)
      ? 'project'
      : parent === getPackageSchemasDir()
        ? 'built-in'
        : 'user';
  return { name, dir, source };
}

/** Finds the changes in progress that should use the new preset. */
async function planChanges(
  root: ResolvedOpenSpecRoot,
  schemaName: string,
  presetName: string
): Promise<{
  updated: Array<{ name: string; filePath: string; text: string }>;
  others: string[];
}> {
  const updated = [];
  const others = [];
  for (const name of await getActiveChangeIds(root.path)) {
    const filePath = path.join(root.changesDir, name, METADATA_FILENAME);
    if (!fs.existsSync(filePath)) {
      // Its schema is the project's default.
      updated.push({ name, filePath, text: stringify({ preset: presetName }) });
      continue;
    }
    const source = fs.readFileSync(filePath, 'utf-8');
    if (usesOnlySchema(source, schemaName)) {
      const text = replaceSetting(filePath, source, 'schema', 'preset', presetName);
      updated.push({ name, filePath, text });
    } else {
      others.push(name);
    }
  }
  return { updated, others };
}

/** Whether a change's metadata has this schema, and no preset. */
function usesOnlySchema(metadata: string, schemaName: string): boolean {
  try {
    const { schema, preset } = parse(metadata) as { schema?: unknown; preset?: unknown };
    return schema === schemaName && preset === undefined;
  } catch {
    return false;
  }
}

/** Copies a folder. Links are followed, because what they link to might not be copied. */
function copyFolder(from: string, to: string): void {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    const source = path.join(from, name);
    if (fs.statSync(source).isDirectory()) {
      copyFolder(source, path.join(to, name));
    } else {
      fs.copyFileSync(source, path.join(to, name));
    }
  }
}
