import { z } from 'zod';
import { findUnsafeKeySegment } from './config-values.js';

export { getNestedValue, formatValueYaml, hasUnsafeKeySegment } from './config-values.js';

/**
 * Zod schema for global OpenSpec configuration.
 * Uses passthrough() to preserve unknown fields for forward compatibility.
 */
export const GlobalConfigSchema = z
  .object({
    featureFlags: z
      .record(z.string(), z.boolean())
      .optional()
      .default({}),
    profile: z
      .enum(['core', 'custom'])
      .optional()
      .default('core'),
    delivery: z
      .enum(['both', 'skills', 'commands'])
      .optional()
      // Read for older configs; OpenSpec 2.0 installs skills only.
      .default('skills'),
    workflows: z
      .array(z.string())
      .optional(),
    defaultStore: z
      .string()
      .optional()
      .describe(
        'Store id used as fallback root when no explicit --store, local root, or project-level store: pointer resolves'
      ),
    // passthrough keeps runtime-managed fields (anonymousId, noticeSeen) valid
    // under CLI validate when users only set telemetry.enabled.
    telemetry: z
      .object({
        enabled: z.boolean().optional(),
      })
      .passthrough()
      .optional(),
    // Runtime-managed (like telemetry.noticeSeen); not user-settable via CLI set.
    completionTipSeen: z.boolean().optional(),
    standaloneTipSeen: z.boolean().optional(),
    skillsScope: z.enum(['global', 'project']).optional(),
  })
  .passthrough();

export type GlobalConfigType = z.infer<typeof GlobalConfigSchema>;

/**
 * Default configuration values.
 */
export const DEFAULT_CONFIG: GlobalConfigType = {
  featureFlags: {},
  profile: 'core',
  delivery: 'skills',
};

const KNOWN_TOP_LEVEL_KEYS = new Set([
  ...Object.keys(DEFAULT_CONFIG),
  'workflows',
  'defaultStore',
  'telemetry',
  'skillsScope',
]);

/** Nested keys users may set under `telemetry` via the CLI. */
const TELEMETRY_SETTABLE_KEYS = new Set(['enabled']);

/**
 * Validate a config key path for CLI set operations.
 * Unknown top-level keys are rejected unless explicitly allowed by the caller.
 */
export function validateConfigKeyPath(path: string): { valid: boolean; reason?: string } {
  const rawKeys = path.split('.');

  if (rawKeys.length === 0 || rawKeys.some((key) => key.trim() === '')) {
    return { valid: false, reason: 'Key path must not be empty' };
  }

  const unsafeKey = findUnsafeKeySegment(rawKeys);
  if (unsafeKey) {
    return { valid: false, reason: `Key segment "${unsafeKey}" is not allowed` };
  }

  const rootKey = rawKeys[0];
  if (!KNOWN_TOP_LEVEL_KEYS.has(rootKey)) {
    return { valid: false, reason: `Unknown top-level key "${rootKey}"` };
  }

  if (rootKey === 'featureFlags') {
    if (rawKeys.length > 2) {
      return { valid: false, reason: 'featureFlags values are booleans and do not support nested keys' };
    }
    return { valid: true };
  }

  if (rootKey === 'telemetry') {
    if (rawKeys.length === 1) {
      return { valid: false, reason: 'Set nested keys under telemetry (e.g. telemetry.enabled)' };
    }
    if (rawKeys.length !== 2 || !TELEMETRY_SETTABLE_KEYS.has(rawKeys[1])) {
      return {
        valid: false,
        reason: `Unknown telemetry key "${rawKeys.slice(1).join('.')}" (allowed: enabled)`,
      };
    }
    return { valid: true };
  }

  if (rawKeys.length > 1) {
    return { valid: false, reason: `"${rootKey}" does not support nested keys` };
  }

  return { valid: true };
}

/**
 * Set a nested value in an object using dot notation.
 * Creates intermediate objects as needed.
 *
 * @param obj - The object to modify (mutated in place)
 * @param path - Dot-separated path (e.g., "featureFlags.someFlag")
 * @param value - The value to set
 */
export function setNestedValue(obj: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split('.');

  // Compared literally rather than through a helper, so the guard is plain to a
  // reader and to static analysis. Checked for the whole path before anything is
  // written, so a rejected key never leaves half-created objects behind.
  for (const key of keys) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return;
    }
  }

  let current: Record<string, unknown> = obj;

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (current[key] === undefined || current[key] === null || typeof current[key] !== 'object') {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }

  const lastKey = keys[keys.length - 1];
  current[lastKey] = value;
}

/**
 * Delete a nested value from an object using dot notation.
 *
 * @param obj - The object to modify (mutated in place)
 * @param path - Dot-separated path (e.g., "featureFlags.someFlag")
 * @returns true if the key existed and was deleted, false otherwise
 */
export function deleteNestedValue(obj: Record<string, unknown>, path: string): boolean {
  const keys = path.split('.');

  for (const key of keys) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return false;
    }
  }

  let current: Record<string, unknown> = obj;

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (current[key] === undefined || current[key] === null || typeof current[key] !== 'object') {
      return false;
    }
    current = current[key] as Record<string, unknown>;
  }

  const lastKey = keys[keys.length - 1];
  if (lastKey in current) {
    delete current[lastKey];
    return true;
  }
  return false;
}

/**
 * Coerce a string value to its appropriate type.
 * - "true" / "false" -> boolean
 * - Numeric strings -> number
 * - JSON arrays/objects -> parsed containers
 * - Everything else -> string
 *
 * @param value - The string value to coerce
 * @param forceString - If true, always return the value as a string
 * @returns The coerced value
 */
export function coerceValue(
  value: string,
  forceString: boolean = false
): string | number | boolean | unknown[] | Record<string, unknown> {
  if (forceString) {
    return value;
  }

  // Boolean coercion
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }

  // Number coercion - must be a valid finite number
  const num = Number(value);
  if (!isNaN(num) && isFinite(num) && value.trim() !== '') {
    return num;
  }

  const jsonContainer = parseJsonContainer(value);
  if (jsonContainer !== undefined) {
    return jsonContainer;
  }

  return value;
}

function parseJsonContainer(value: string): unknown[] | Record<string, unknown> | undefined {
  const trimmed = value.trim();
  const looksLikeContainer =
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}'));

  if (!looksLikeContainer) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    if (parsed !== null && typeof parsed === 'object') {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

/**
 * Validate a configuration object against the schema.
 *
 * @param config - The configuration to validate
 * @returns Validation result with success status and optional error message
 */
export function validateConfig(config: unknown): { success: boolean; error?: string } {
  try {
    GlobalConfigSchema.parse(config);
    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      const zodError = error as z.ZodError;
      const messages = zodError.issues.map((e) => `${e.path.join('.')}: ${e.message}`);
      return { success: false, error: messages.join('; ') };
    }
    return { success: false, error: 'Unknown validation error' };
  }
}
