/**
 * New Change Command
 *
 * Creates a new change directory with optional description and schema in the
 * resolved OpenSpec root. `--store <id>` selects a registered store's
 * root; initiative linking and workspace affected areas are no longer part of
 * this command.
 */

import chalk from 'chalk';
import type { Ora } from 'ora';
import path from 'path';
import { newProjectSchema } from '../../core/working-specs.js';
import { createChange, validateChangeName } from '../../utils/change-utils.js';
import { formatChangeLocation } from '../../core/planning-home.js';
import {
  resolveRootForCommand,
  RootSelectionError,
  toPlanningHome,
  toRootOutput,
  withStoreFlag,
  type ResolvedOpenSpecRoot,
  type RootOutput,
  isStoreSelectedRoot,
} from '../../core/root-selection.js';
import { readProjectConfig } from '../../core/project-config.js';
import {
  choosePresetForNewChange,
  printJson,
  statusFromError,
  validateSchemaExists,
} from './shared.js';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

export interface NewChangeOptions {
  description?: string;
  goal?: string;
  schema?: string;
  preset?: string;
  store?: string;
  storePath?: string;
  initiative?: string;
  areas?: string;
  json?: boolean;
}

interface NewChangeOutput {
  change: {
    id: string;
    path: string;
    metadataPath: string;
    schema: string;
    preset?: string;
  };
  root: RootOutput;
}

// -----------------------------------------------------------------------------
// Command Implementation
// -----------------------------------------------------------------------------

function assertRemovedOptionsAbsent(options: NewChangeOptions): void {
  if (options.initiative !== undefined) {
    throw new RootSelectionError(
      '--initiative is no longer supported. Normal changes no longer attach to initiatives; --store <id> selects the OpenSpec root.',
      'initiative_option_removed',
      { target: 'change.options' }
    );
  }

  if (options.areas !== undefined) {
    throw new RootSelectionError(
      '--areas is no longer supported. Workspace affected areas are not part of the normal OpenSpec root path.',
      'areas_option_removed',
      { target: 'change.options' }
    );
  }
}

function printCreatedChangeHuman(
  payload: NewChangeOutput,
  root: ResolvedOpenSpecRoot
): void {
  // A relative path is only honest when the root is where the user
  // stands; a distant ancestor root gets the absolute path.
  const location =
    !isStoreSelectedRoot(root) && root.path === process.cwd()
      ? formatChangeLocation(toPlanningHome(root), payload.change.id)
      : payload.change.path;
  console.log(`Created change '${payload.change.id}' at ${location}/`);
  console.log(`Schema: ${payload.change.schema}`);
  if (payload.change.preset) {
    console.log(`Preset: ${payload.change.preset}`);
  }
  console.log(`Next: ${withStoreFlag(root, `openspec status --change ${payload.change.id}`)}`);
}

/**
 * An implicit root is the fallback taken when no `openspec/` directory was
 * found: creating a change there materializes OpenSpec in whatever directory
 * the caller happened to be in, which is how an agent ends up adopting a
 * project that never ran `openspec init` (#1645). The creation itself stays
 * zero-config; this only makes it visible.
 */
function printImplicitRootNotice(root: ResolvedOpenSpecRoot): void {
  if (root.source !== 'implicit') {
    return;
  }

  const openspecDir = path.dirname(root.changesDir);
  const relative = path.relative(process.cwd(), openspecDir);
  const location = relative && !relative.startsWith('..') ? relative : openspecDir;

  console.log();
  console.log(
    chalk.dim(`Note: no OpenSpec root was found here, so one was created at ${location}/.`)
  );
  console.log(
    chalk.dim(
      'Run `openspec init` to finish setting this project up, or delete that directory if you meant a different project.'
    )
  );
}

export async function newChangeCommand(name: string | undefined, options: NewChangeOptions): Promise<void> {
  let spinner: Ora | undefined;
  if (!options.json) {
    const { default: ora } = await import('ora');
    spinner = ora();
  }

  try {
    if (!name) {
      throw new Error('Missing required argument <name>');
    }

    const validation = validateChangeName(name);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    assertRemovedOptionsAbsent(options);

    const root = await resolveRootForCommand(options, {
      json: options.json,
      failurePayload: { change: null },
    });
    if (!root) {
      return;
    }

    const projectRoot = root.path;

    const preset = choosePresetForNewChange(options, projectRoot);

    // Validate schema if provided
    if (options.schema) {
      validateSchemaExists(options.schema, projectRoot);
    }

    // Resolve the schema once (preset, then --schema, then config, then the root default)
    // and hand it to createChange, so the progress line names the schema the
    // change gets and config warnings print only once. An empty --schema is
    // absent, matching createChange's `if (options.schema)`.
    const defaultSchema = root.source === 'implicit' ? newProjectSchema(projectRoot) : root.defaultSchema;
    const resolvedSchema =
      preset?.schema.name ??
      (options.schema || (readProjectConfig(projectRoot)?.schema ?? defaultSchema));
    if (spinner) {
      spinner.start(
        preset
          ? `Creating change '${name}' with preset '${preset.name}'...`
          : `Creating change '${name}' with schema '${resolvedSchema}'...`
      );
    }

    const result = await createChange(projectRoot, name, {
      schema: resolvedSchema,
      ...(preset ? { preset } : {}),
      defaultSchema,
      changesDir: root.changesDir,
      metadata: {
        ...(options.goal ? { goal: options.goal } : {}),
      },
    });

    // If description provided, create README.md with description
    if (options.description) {
      const { promises: fs } = await import('fs');
      const readmePath = path.join(result.changeDir, 'README.md');
      await fs.writeFile(readmePath, `# ${name}\n\n${options.description}\n`, 'utf-8');
    }

    const payload: NewChangeOutput = {
      change: {
        id: name,
        path: result.changeDir,
        metadataPath: path.join(result.changeDir, '.openspec.yaml'),
        schema: result.schema,
        ...(preset ? { preset: preset.name } : {}),
      },
      root: toRootOutput(root),
    };

    if (options.json) {
      printJson(payload);
      return;
    }

    spinner?.stop();
    printCreatedChangeHuman(payload, root);
    printImplicitRootNotice(root);
  } catch (error) {
    spinner?.stop();
    if (options.json) {
      printJson({
        change: null,
        status: [statusFromError(error)],
      });
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}
