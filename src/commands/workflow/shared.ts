/**
 * Shared Types and Utilities for Artifact Workflow Commands
 *
 * This module contains types, constants, and validation helpers used across
 * multiple artifact workflow commands.
 */

import chalk from 'chalk';
import path from 'path';
import {
  describeNestedChange,
  findNestedChangesIn,
} from '../../utils/nested-change.js';
import { discoverStoreChanges } from '../../core/store/worktrees.js';
import { StoreError } from '../../core/store/errors.js';
import * as fs from 'fs';
import { getSchemaDir, listSchemas } from '../../core/artifact-graph/index.js';
import type { ReferenceIndexEntry } from '../../core/references.js';
import type { OperationLifecycleFields } from '../../core/lifecycle.js';
import { isRootSelectionError } from '../../core/root-selection.js';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

export interface ChangeCommandStatus {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  target?: string;
  fix?: string;
}

export interface TaskItem {
  id: string;
  description: string;
  done: boolean;
  sourcePath: string;
  line: number;
}

export interface ApplyInstructions extends OperationLifecycleFields {
  changeName: string;
  changeDir: string;
  schemaName: string;
  contextFiles: Record<string, string[]>;
  progress: {
    total: number;
    complete: number;
    remaining: number;
  };
  tasks: TaskItem[];
  taskTrackingConfigured: boolean;
  unavailableTrackingFiles?: Array<{
    path: string;
    reason: string;
  }>;
  state: 'blocked' | 'all_done' | 'ready';
  missingArtifacts?: string[];
  /**
   * Everything still to build before apply can run, in build order - the
   * transitive closure of the schema's `apply.requires`, so it can be longer
   * than `missingArtifacts`, which stops at the first hop apply blocks on.
   */
  missingPrerequisites?: string[];
  /** Non-blocking problems with the change, reported alongside the instruction. */
  warnings?: string[];
  instruction: string;
  /** Referenced-store index (read-only upstream context; omitted when none declared) */
  references?: ReferenceIndexEntry[];
  /** Current project background from the selected root. */
  context?: string;
  /** Current advisory guidance for apply. */
  operationGuidance?: string[];
}

export interface ArchiveInstructions extends OperationLifecycleFields {
  changeName: string;
  /** Current project background from the selected root. */
  context?: string;
  /** Current advisory guidance for archive. */
  operationGuidance?: string[];
}

export interface CreateInstructions extends OperationLifecycleFields {
  /** Current project background from the selected root. */
  context?: string;
}

// -----------------------------------------------------------------------------
// Constants
// -----------------------------------------------------------------------------

export { DEFAULT_SCHEMA } from './default-schema.js';

// -----------------------------------------------------------------------------
// Utility Functions
// -----------------------------------------------------------------------------

export function printJson(payload: unknown): void {
  console.log(JSON.stringify(payload, null, 2));
}

export function statusFromError(error: unknown): ChangeCommandStatus {
  if (isRootSelectionError(error)) {
    return { ...error.diagnostic };
  }
  if (error instanceof StoreError) {
    return {
      ...error.diagnostic,
      severity: error.diagnostic.severity === 'warning' ? 'warning' : 'error',
    };
  }

  return {
    severity: 'error',
    code: 'change_error',
    message: error instanceof Error ? error.message : String(error),
  };
}

/**
 * Checks if color output is disabled via NO_COLOR env or --no-color flag.
 */
export function isColorDisabled(): boolean {
  return process.env.NO_COLOR === '1' || process.env.NO_COLOR === 'true';
}

/**
 * Gets the color function based on status.
 */
export function getStatusColor(status: 'done' | 'skipped' | 'ready' | 'blocked'): (text: string) => string {
  if (isColorDisabled()) {
    return (text: string) => text;
  }
  switch (status) {
    case 'done':
      return chalk.green;
    case 'skipped':
      return chalk.gray;
    case 'ready':
      return chalk.yellow;
    case 'blocked':
      return chalk.red;
  }
}

/**
 * Gets the status indicator for an artifact.
 */
export function getStatusIndicator(status: 'done' | 'skipped' | 'ready' | 'blocked'): string {
  const color = getStatusColor(status);
  switch (status) {
    case 'done':
      return color('[x]');
    case 'skipped':
      return color('[~]');
    case 'ready':
      return color('[ ]');
    case 'blocked':
      return color('[-]');
  }
}

/**
 * Returns the list of available change directory names under openspec/changes/.
 * Excludes the archive directory and hidden directories.
 */
export async function getAvailableChanges(
  projectRoot: string,
  changesDir = path.join(projectRoot, 'openspec', 'changes')
): Promise<string[]> {
  const changesPath = changesDir;
  let localNames: string[] = [];
  try {
    const entries = await fs.promises.readdir(changesPath, { withFileTypes: true });
    localNames = entries
      .filter((e) => e.isDirectory() && e.name !== 'archive' && !e.name.startsWith('.'))
      .map((e) => e.name);
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  const discovery = await discoverStoreChanges(projectRoot);
  if (!discovery.hasLinkedWorktrees) {
    return localNames;
  }

  const combined = new Set(localNames);
  for (const name of discovery.activeChanges.keys()) {
    combined.add(name);
  }
  return Array.from(combined);
}

/**
 * Validates a change name used to look up an existing change directory.
 * Lookup accepts any directory name that `getAvailableChanges` could return
 * (the kebab-case convention in `validateChangeName` applies at creation
 * time only); it only rejects names that would escape the changes directory
 * or address entries `getAvailableChanges` excludes (hidden dirs, archive).
 *
 * @returns An error message, or undefined if the name is safe to look up
 */
function validateChangeLookupName(changeName: string): string | undefined {
  if (changeName === '.' || changeName === '..') {
    return 'Change name cannot be a relative path segment';
  }
  if (changeName.includes('/') || changeName.includes('\\')) {
    return 'Change name cannot contain path separators';
  }
  if (changeName.includes('\0')) {
    return 'Change name cannot contain null characters';
  }
  if (changeName.startsWith('.')) {
    return 'Change name cannot start with a dot';
  }
  if (changeName === 'archive') {
    return "'archive' is reserved for archived changes";
  }
  return undefined;
}

/**
 * Validates that a change exists and returns available changes if not.
 * Checks directory existence directly to support scaffolded changes (without proposal.md).
 */
export async function validateChangeExists(
  changeName: string | undefined,
  projectRoot: string,
  changesDir = path.join(projectRoot, 'openspec', 'changes'),
  hints: { newChangeHint?: string } = {}
): Promise<string> {
  // Hints must stay pasteable: callers with a selected store pass a
  // store-carrying hint so following it lands in the same root.
  const newChangeHint = hints.newChangeHint ?? 'openspec new change <name>';

  if (!changeName) {
    const available = await getAvailableChanges(projectRoot, changesDir);
    if (available.length === 0) {
      throw new Error(`No changes found. Create one with: ${newChangeHint}`);
    }
    throw new Error(
      `Missing required option --change. Available changes:\n  ${available.join('\n  ')}`
    );
  }

  // Validate change name format to prevent path traversal
  const lookupError = validateChangeLookupName(changeName);
  if (lookupError) {
    throw new Error(`Invalid change name '${changeName}': ${lookupError}`);
  }

  // Check directory existence directly
  const changePath = path.join(changesDir, changeName);
  const exists = fs.existsSync(changePath) && fs.statSync(changePath).isDirectory();

  if (!exists) {
    const available = await getAvailableChanges(projectRoot, changesDir);
    if (available.length === 0) {
      throw new Error(
        `Change '${changeName}' not found. No changes exist. Create one with: ${newChangeHint}`
      );
    }
    throw new Error(
      `Change '${changeName}' not found. Available changes:\n  ${available.join('\n  ')}`
    );
  }

  // The directory exists but is a namespace folder wrapping nested change
  // directories. Every artifact lookup below it would report "not started" for
  // work that is in fact there, so say what is actually wrong instead (#1846).
  const nested = await findNestedChangesIn(changesDir, changeName);
  if (nested) {
    throw new Error(describeNestedChange(nested));
  }

  return changeName;
}

/**
 * Validates that a schema exists and returns available schemas if not.
 *
 * @param schemaName - The schema name to validate
 * @param projectRoot - Optional project root for project-local schema resolution
 */
export function validateSchemaExists(schemaName: string, projectRoot?: string): string {
  const schemaDir = getSchemaDir(schemaName, projectRoot);
  if (!schemaDir) {
    const availableSchemas = listSchemas(projectRoot);
    throw new Error(
      `Schema '${schemaName}' not found. Available schemas:\n  ${availableSchemas.join('\n  ')}`
    );
  }
  return schemaName;
}
