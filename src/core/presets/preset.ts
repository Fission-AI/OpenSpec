/**
 * Reads presets and the schemas they use from a preset collection: a folder
 * with presets in `presets/` and, optionally, schemas in `schemas/`.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { getPackageSchemasDir, loadSchemaFromDir } from '../artifact-graph/resolver.js';
import { parseConfigYaml, parseSettings, type Settings } from '../project-config.js';
import { FileSystemUtils } from '../../utils/file-system.js';
import { PresetError } from './errors.js';

/** The fields a preset can set. The others in config.yaml belong to a project. */
const PRESET_FIELDS = ['schema', 'context', 'rules', 'operations', 'lifecycle'];

/** A preset collection on this machine. */
export interface PresetCollection {
  /** Its repo URL or path, for messages. */
  name: string;
  dir: string;
  /** Whether `dir` is a downloaded copy of a repo, rather than a local folder. */
  downloaded: boolean;
}

export interface Preset {
  name: string;
  filePath: string;
  collection: PresetCollection;
  schema: { name: string; dir: string };
  settings: Settings;
}

/**
 * How messages name a file in a preset collection. For a repo, it's the file's
 * path in the repo: editing the downloaded copy would change the preset on
 * this machine only.
 *
 * @param repo - What to call the repo
 */
export function shownPath(
  file: string,
  collection: PresetCollection,
  repo: string = collection.name
): string {
  return collection.downloaded
    ? `${path.relative(collection.dir, file).split(path.sep).join('/')} in ${repo}`
    : file;
}

/** Finishes the fix for a problem in a preset collection, which might need a new commit. */
export function withUpdateStep(fix: string, collection: PresetCollection): string {
  return collection.downloaded
    ? `${fix} If you've already linked the preset, then run: openspec preset update`
    : fix;
}

/**
 * Reads one preset, and finds the schema it uses.
 *
 * @throws PresetError if the preset is missing or invalid
 */
export function readPreset(name: string, collection: PresetCollection): Preset {
  const presetsDir = path.join(collection.dir, 'presets');
  const fileName = `${name}.yaml`;
  const invalid = (problem: string, fix: string): never => {
    throw new PresetError(
      `Preset '${name}' from ${collection.name} ${problem}`,
      'preset_invalid',
      { target: 'preset', fix: withUpdateStep(fix, collection) }
    );
  };

  // Listed rather than opened by name: macOS and Windows ignore capital
  // letters, so a name could work there and fail on Linux.
  if (!listNames(presetsDir).includes(fileName)) {
    throw new PresetError(
      `There's no preset named '${name}' in ${collection.name}.`,
      'preset_not_found',
      { target: 'preset', fix: `Check the name. A preset is a file in the preset collection's presets folder, such as presets/${fileName}.` }
    );
  }

  const filePath = path.join(presetsDir, fileName);
  const fileToFix = shownPath(filePath, collection, 'that repo');
  let raw: unknown;
  try {
    FileSystemUtils.assertPathWithin(collection.dir, filePath);
    raw = parseConfigYaml(fs.readFileSync(filePath, 'utf-8'));
  } catch (error) {
    return invalid(`can't be read: ${reason(error, collection)}`, `Fix ${fileToFix}.`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return invalid('must set schema.', `Add schema to ${fileToFix}.`);
  }

  const fields = raw as Record<string, unknown>;
  const unsupported = Object.keys(fields).filter((field) => !PRESET_FIELDS.includes(field));
  if (unsupported.length > 0) {
    return invalid(
      `sets ${unsupported.join(', ')}, which a preset can't set.`,
      `Remove it from ${fileToFix}. A preset can set ${PRESET_FIELDS.join(', ')}.`
    );
  }
  const schemaName = fields.schema;
  if (typeof schemaName !== 'string' || schemaName.trim().length === 0) {
    return invalid('must set schema.', `Add schema to ${fileToFix}.`);
  }

  return {
    name,
    filePath,
    collection,
    schema: { name: schemaName, dir: findSchemaDir(schemaName, collection, invalid) },
    settings: parsePresetSettings(fields, (problem) =>
      invalid(`isn't valid: ${problem}`, `Fix ${fileToFix}.`)
    ),
  };
}

/**
 * Parses a preset's settings. Stops at a value that config.yaml would leave
 * out with a warning, because that would drop a team's rules from its changes.
 *
 * @param invalid - Called with the first problem
 */
export function parsePresetSettings(
  fields: Record<string, unknown>,
  invalid: (problem: string) => never
): Settings {
  // The messages are written for config.yaml, so they can say what's left out.
  return parseSettings(fields, (message) =>
    invalid(message.replace(/, ignoring [^.]*| in config\b/g, ''))
  );
}

/**
 * Finds a preset's schema in its own preset collection, then among the
 * built-in ones. The collection's comes first so that a new built-in schema
 * can't replace one that a preset already uses.
 */
function findSchemaDir(
  name: string,
  collection: PresetCollection,
  invalid: (problem: string, fix: string) => never
): string {
  if (name === '.' || name === '..' || /[\\/:]/.test(name)) {
    return invalid(
      `sets schema to a path, ${name}.`,
      "Use the schema's name: the name of its folder in the preset collection's schemas folder, or of a built-in schema."
    );
  }

  const schemasDir = path.join(collection.dir, 'schemas');
  const dir = path.join(schemasDir, name);
  const toFix = (file: string) => shownPath(file, collection, 'that repo');
  let schemaDir: string | undefined;
  if (listNames(schemasDir).includes(name)) {
    try {
      for (const target of [dir, path.join(dir, 'schema.yaml'), path.join(dir, 'templates')]) {
        FileSystemUtils.assertPathWithin(collection.dir, target);
      }
    } catch {
      return invalid(
        `uses the schema '${name}', which is outside its preset collection.`,
        `Replace ${toFix(dir)} with a copy of the schema.`
      );
    }
    if (fs.existsSync(path.join(dir, 'schema.yaml'))) {
      schemaDir = dir;
    }
  }
  if (!schemaDir && listNames(getPackageSchemasDir()).includes(name)) {
    schemaDir = path.join(getPackageSchemasDir(), name);
  }
  if (!schemaDir) {
    return invalid(
      `uses the schema '${name}', which isn't in its preset collection or built in.`,
      `Add the schema as ${toFix(dir)}, or use a built-in schema.`
    );
  }

  try {
    loadSchemaFromDir(schemaDir);
  } catch (error) {
    return invalid(
      `uses the schema '${name}', which isn't valid: ${reason(error, collection)}`,
      `Fix ${toFix(path.join(dir, 'schema.yaml'))}.`
    );
  }
  return schemaDir;
}

/** The names in a folder, exactly as written. Empty if there's no such folder. */
function listNames(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

/** What went wrong, on one line. */
function reason(error: unknown, { dir, downloaded }: PresetCollection): string {
  const line = error instanceof Error ? error.message.split('\n')[0] : String(error);
  return downloaded ? line.replaceAll(dir + path.sep, '') : line;
}
