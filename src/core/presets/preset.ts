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
}

export interface Preset {
  name: string;
  filePath: string;
  collection: PresetCollection;
  schema: { name: string; dir: string };
  settings: Settings;
  /** One message for each setting that's left out because it isn't valid. */
  warnings: string[];
}

/**
 * Reads one preset, and finds the schema it uses.
 *
 * @throws PresetError if the preset is missing or invalid
 */
export function readPreset(name: string, collection: PresetCollection): Preset {
  const presetsDir = path.join(collection.dir, 'presets');
  const fileName = `${name}.yaml`;
  const invalid = (problem: string, fix?: string): never => {
    throw new PresetError(
      `Preset '${name}' from ${collection.name} ${problem}`,
      'preset_invalid',
      { target: 'preset', ...(fix ? { fix } : {}) }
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
  let raw: unknown;
  try {
    FileSystemUtils.assertPathWithin(collection.dir, filePath);
    raw = parseConfigYaml(fs.readFileSync(filePath, 'utf-8'));
  } catch (error) {
    return invalid(`can't be read: ${firstLine(error)}`, `Fix ${filePath}.`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return invalid('must set schema.', `Add schema to ${filePath}.`);
  }

  const fields = raw as Record<string, unknown>;
  const unsupported = Object.keys(fields).filter((field) => !PRESET_FIELDS.includes(field));
  if (unsupported.length > 0) {
    return invalid(
      `sets ${unsupported.join(', ')}, which a preset can't set.`,
      `Remove it from ${filePath}. A preset can set ${PRESET_FIELDS.join(', ')}.`
    );
  }
  const schemaName = fields.schema;
  if (typeof schemaName !== 'string' || schemaName.trim().length === 0) {
    return invalid('must set schema.', `Add schema to ${filePath}.`);
  }

  const warnings: string[] = [];
  return {
    name,
    filePath,
    collection,
    schema: { name: schemaName, dir: findSchemaDir(schemaName, collection.dir, invalid) },
    settings: parseSettings(fields, (message) => warnings.push(`Preset '${name}': ${message}`)),
    warnings,
  };
}

/**
 * Finds a preset's schema in its own preset collection, then among the
 * built-in ones. The collection's comes first so that a new built-in schema
 * can't replace one that a preset already uses.
 */
function findSchemaDir(
  name: string,
  collectionDir: string,
  invalid: (problem: string, fix?: string) => never
): string {
  if (name === '.' || name === '..' || /[\\/:]/.test(name)) {
    return invalid(
      `sets schema to a path, ${name}.`,
      "Use the schema's name: the name of its folder in the preset collection's schemas folder, or of a built-in schema."
    );
  }

  const schemasDir = path.join(collectionDir, 'schemas');
  let schemaDir: string | undefined;
  if (listNames(schemasDir).includes(name)) {
    const dir = path.join(schemasDir, name);
    try {
      for (const target of [dir, path.join(dir, 'schema.yaml'), path.join(dir, 'templates')]) {
        FileSystemUtils.assertPathWithin(collectionDir, target);
      }
    } catch {
      return invalid(
        `uses the schema '${name}', which is outside its preset collection.`,
        `Replace ${dir} with a copy of the schema.`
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
      `Add the schema to ${schemasDir}, or use a built-in schema.`
    );
  }

  try {
    loadSchemaFromDir(schemaDir);
  } catch (error) {
    return invalid(`uses the schema '${name}', which isn't valid: ${firstLine(error)}`);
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

function firstLine(error: unknown): string {
  return error instanceof Error ? error.message.split('\n')[0] : String(error);
}
