import { existsSync, readFileSync, statSync } from 'fs';
import path from 'path';
import { isMap, isScalar, isSeq, parseDocument, type Document, type Pair } from 'yaml';
import { z } from 'zod';

import { getStoreMetadataPath } from './store/foundation.js';

export const OPERATION_IDS = ['apply', 'archive'] as const;
export type OperationId = (typeof OPERATION_IDS)[number];

export interface OperationConfig {
  guidance?: string[];
}

export type OperationsConfig = Partial<Record<OperationId, OperationConfig>>;

const OperationConfigSchema = z.object({
  guidance: z.array(z.string()).optional(),
});

/**
 * Zod schema for project configuration.
 *
 * Purpose:
 * 1. Documentation - clearly defines the config file structure
 * 2. Type safety - TypeScript infers ProjectConfig type from schema
 * 3. Runtime validation - uses safeParse() for resilient field-by-field validation
 *
 * Why Zod over manual validation:
 * - Helps understand OpenSpec's data interfaces at a glance
 * - Single source of truth for type and validation
 * - Consistent with other OpenSpec schemas
 */
export const ProjectConfigSchema = z.object({
  // Required: which schema to use (e.g., "spec-driven", or project-local schema name)
  schema: z
    .string()
    .min(1)
    .describe('The workflow schema to use (e.g., "spec-driven")'),

  // Optional: project context (injected into all artifact instructions)
  // Max size: 50KB (enforced during parsing)
  context: z
    .string()
    .optional()
    .describe('Project context injected into all artifact instructions'),

  // Optional: per-artifact rules (additive to schema's built-in guidance)
  rules: z
    .record(
      z.string(), // artifact ID
      z.array(z.string()) // list of rules
    )
    .optional()
    .describe('Per-artifact rules, keyed by artifact ID'),

  // Optional: schema-scoped context/rules overrides, keyed by schema name.
  // A project can register multiple schemas (built-in plus forked/local
  // ones); the `context`/`rules` fields above apply to all of them, and this
  // is the only way to add context or rules that apply to just one schema.
  // Layered on top of (additive to) the fields above, never a replacement.
  schemas: z
    .record(
      z.string(), // schema name
      z.object({
        context: z.string().optional(),
        rules: z.record(z.string(), z.array(z.string())).optional(),
      })
    )
    .optional()
    .describe('Schema-scoped context/rules overrides, keyed by schema name'),

  // Optional: per-operation advisory guidance, kept separate from artifact rules.
  operations: z
    .object({
      apply: OperationConfigSchema.optional(),
      archive: OperationConfigSchema.optional(),
    })
    .optional()
    .describe('Per-operation advisory guidance'),

  // Note: the `references` field (id strings or {id, remote} maps) is
  // deliberately absent here — readProjectConfig parses and normalizes
  // it by hand (see DeclarationEntry below); a schema entry nothing
  // parses would only drift from the real behavior.

  // Optional: the declared default store. Only consulted by root
  // resolution when this openspec/ directory is config-only (no specs/
  // or changes/); a fallback, never an override.
  // `store: <id>` uses the registered (shared) checkout. The map form can
  // ask for a checkout dedicated to this project directory. Root resolution
  // parses this strictly through readStorePointer.
  store: z
    .union([
      z.string(),
      z.object({ id: z.string(), checkout: z.enum(['shared', 'dedicated']).optional() }).strict(),
    ])
    .optional()
    .describe('Store used as the OpenSpec root when no local planning shape exists: an id, or { id, checkout }'),

  // Optional: GitHub Copilot integration preferences. `cloudAgent` is the
  // opt-in for generating the Copilot cloud coding-agent files (a GitHub
  // Actions workflow + agent file); absent means "not yet decided".
  githubCopilot: z
    .object({
      cloudAgent: z.boolean().optional(),
    })
    .optional()
    .describe('GitHub Copilot integration preferences'),

  // Optional: `project` records that the team chose to keep OpenSpec's skills
  // in this repository, so `openspec update` stops offering the move to the
  // skills installed on each machine.
  skillsScope: z
    .enum(['project', 'global'])
    .optional()
    .describe('Where this project keeps its OpenSpec skills'),
});

/** Normalized in-memory shape of a referenced store declaration. */
export interface DeclarationEntry {
  id: string;
  /** Clone source rendered into onboarding fixes. */
  remote?: string;
}

/** Schema-scoped `context`/`rules` override; see `schemas` on ProjectConfigSchema. */
export interface ScopedProjectConfig {
  context?: string;
  rules?: Record<string, string[]>;
}

export type ProjectConfig = z.infer<typeof ProjectConfigSchema> & {
  references?: DeclarationEntry[];
};

export interface OperationInputs {
  context?: string;
  operationGuidance?: string[];
}

export function loadOperationInputs(
  projectConfig: ProjectConfig | null,
  operationId: OperationId
): OperationInputs {
  const context =
    projectConfig?.context !== undefined && projectConfig.context.trim().length > 0
      ? projectConfig.context
      : undefined;
  const guidance = projectConfig?.operations?.[operationId]?.guidance;
  const operationGuidance = guidance && guidance.length > 0 ? guidance : undefined;

  return {
    ...(context !== undefined ? { context } : {}),
    ...(operationGuidance !== undefined ? { operationGuidance } : {}),
  };
}

function parseOperations(raw: unknown): OperationsConfig | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    console.warn(`Invalid 'operations' field in config (must be object)`);
    return undefined;
  }

  const supported = new Set<string>(OPERATION_IDS);
  const operations: OperationsConfig = {};

  for (const [operationId, value] of Object.entries(raw)) {
    if (!supported.has(operationId)) {
      console.warn(
        `Unknown operation ID '${operationId}' in config. Supported operation IDs: ${OPERATION_IDS.join(', ')}`
      );
      continue;
    }

    const typedOperationId = operationId as OperationId;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      console.warn(
        `Invalid 'operations.${operationId}' field in config (must be object), ignoring this operation`
      );
      continue;
    }

    const operation = value as Record<string, unknown>;
    const unknownFields = Object.keys(operation).filter((field) => field !== 'guidance');
    if (unknownFields.length > 0) {
      console.warn(
        `Unknown field(s) in 'operations.${operationId}': ${unknownFields.join(', ')}. Supported fields: guidance`
      );
    }

    if (operation.guidance === undefined) {
      continue;
    }

    const guidanceResult = z.array(z.string()).safeParse(operation.guidance);
    if (!guidanceResult.success) {
      console.warn(
        `Guidance for operation '${operationId}' must be an array of strings, ignoring this operation's guidance`
      );
      continue;
    }

    const guidance = guidanceResult.data.filter((entry) => entry.length > 0);
    if (guidance.length < guidanceResult.data.length) {
      console.warn(
        `Some guidance for operation '${operationId}' are empty strings, ignoring them`
      );
    }
    if (guidance.length > 0) {
      operations[typedOperationId] = { guidance };
    }
  }

  return Object.keys(operations).length > 0 ? operations : undefined;
}

/**
 * Parser for `schemas:` overrides: an object keyed by schema name, each
 * value optionally carrying its own `context` string and `rules` map. Mirrors
 * the resilient, warn-and-drop parsing used for the top-level `context` and
 * `rules` fields (including the null-prototype guard on rule keys), just
 * applied once per schema name.
 */
function parseScopedSchemas(raw: unknown): Record<string, ScopedProjectConfig> | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    console.warn(`Invalid 'schemas' field in config (must be object)`);
    return undefined;
  }

  const parsedSchemas: Record<string, ScopedProjectConfig> = Object.create(null);
  let hasValidSchemas = false;

  for (const [schemaName, value] of Object.entries(raw)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      console.warn(
        `Invalid 'schemas.${schemaName}' field in config (must be object), ignoring this schema's overrides`
      );
      continue;
    }

    const scopedRaw = value as Record<string, unknown>;
    const unknownFields = Object.keys(scopedRaw).filter(
      (field) => field !== 'context' && field !== 'rules'
    );
    if (unknownFields.length > 0) {
      console.warn(
        `Unknown field(s) in 'schemas.${schemaName}': ${unknownFields.join(', ')}. Supported fields: context, rules`
      );
    }

    const scoped: ScopedProjectConfig = {};

    if (scopedRaw.context !== undefined) {
      const contextResult = z.string().safeParse(scopedRaw.context);
      if (contextResult.success) {
        const contextSize = Buffer.byteLength(contextResult.data, 'utf-8');
        if (contextSize > MAX_CONTEXT_SIZE) {
          console.warn(
            `Context too large in 'schemas.${schemaName}.context' (${(contextSize / 1024).toFixed(1)}KB, limit: ${MAX_CONTEXT_SIZE / 1024}KB)`
          );
          console.warn(`Ignoring 'schemas.${schemaName}.context' field`);
        } else {
          scoped.context = contextResult.data;
        }
      } else {
        console.warn(`Invalid 'schemas.${schemaName}.context' field in config (must be string)`);
      }
    }

    if (scopedRaw.rules !== undefined) {
      if (typeof scopedRaw.rules === 'object' && scopedRaw.rules !== null && !Array.isArray(scopedRaw.rules)) {
        const parsedRules: Record<string, string[]> = Object.create(null);
        let hasValidRules = false;

        for (const [artifactId, rules] of Object.entries(scopedRaw.rules)) {
          const rulesArrayResult = z.array(z.string()).safeParse(rules);

          if (rulesArrayResult.success) {
            const validRules = rulesArrayResult.data.filter((r) => r.length > 0);
            if (validRules.length > 0) {
              parsedRules[artifactId] = validRules;
              hasValidRules = true;
            }
            if (validRules.length < rulesArrayResult.data.length) {
              console.warn(
                `Some rules for '${artifactId}' in 'schemas.${schemaName}.rules' are empty strings, ignoring them`
              );
            }
          } else {
            console.warn(
              `Rules for '${artifactId}' in 'schemas.${schemaName}.rules' must be an array of strings, ignoring this artifact's rules`
            );
          }
        }

        if (hasValidRules) {
          scoped.rules = parsedRules;
        }
      } else {
        console.warn(`Invalid 'schemas.${schemaName}.rules' field in config (must be object)`);
      }
    }

    if (scoped.context !== undefined || scoped.rules !== undefined) {
      parsedSchemas[schemaName] = scoped;
      hasValidSchemas = true;
    }
  }

  return hasValidSchemas ? parsedSchemas : undefined;
}

/**
 * Parser for `references:` declarations: string entries or
 * {id, remote} maps, normalized to DeclarationEntry[]. Dedup keys on
 * id and keeps the first position; the first entry carrying a remote
 * supplies it (a later duplicate fills a missing remote, never
 * overrides). Invalid entries drop with a warning like other resilient
 * fields; returns undefined when the field is absent or normalizes to
 * empty.
 */
function parseDeclarationList(raw: unknown): DeclarationEntry[] | undefined {
  const fieldName = 'references';
  if (raw === undefined) {
    return undefined;
  }
  if (!Array.isArray(raw)) {
    console.warn(`Invalid '${fieldName}' field in config (must be an array of store ids)`);
    return undefined;
  }

  const byId = new Map<string, DeclarationEntry>();
  let droppedEntries = false;
  let droppedRemotes = false;

  for (const entry of raw) {
    let declaration: DeclarationEntry | null = null;
    if (typeof entry === 'string') {
      declaration = { id: entry };
    } else if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const candidate = entry as Record<string, unknown>;
      if (typeof candidate.id === 'string') {
        declaration = { id: candidate.id };
        if (typeof candidate.remote === 'string' && candidate.remote.length > 0) {
          declaration.remote = candidate.remote;
        } else if (candidate.remote !== undefined) {
          droppedRemotes = true; // remote dropped, id kept
        }
      }
    }

    if (!declaration) {
      droppedEntries = true;
      continue;
    }

    const existing = byId.get(declaration.id);
    if (!existing) {
      byId.set(declaration.id, declaration);
    } else if (existing.remote === undefined && declaration.remote !== undefined) {
      existing.remote = declaration.remote;
    }
  }

  if (droppedEntries) {
    console.warn(`Some '${fieldName}' entries are invalid, ignoring them`);
  }
  if (droppedRemotes) {
    console.warn(
      `Some '${fieldName}' remotes are not non-empty strings; the ids are kept without a clone source`
    );
  }
  return byId.size > 0 ? [...byId.values()] : undefined;
}

/** The top-level `lifecycle` entries of a parsed config, in file order. */
export function topLevelLifecyclePairs(doc: Document): Pair[] {
  if (!isMap(doc.contents)) {
    return [];
  }
  return doc.contents.items.filter((pair) => isScalar(pair.key) && pair.key.value === 'lifecycle');
}

function hasDuplicateMapKey(node: unknown): boolean {
  if (isMap(node)) {
    const seen = new Set<string>();
    for (const pair of node.items) {
      const key = isScalar(pair.key)
        ? `${typeof pair.key.value}:${String(pair.key.value)}`
        : String(pair.key);
      if (seen.has(key) || hasDuplicateMapKey(pair.value)) {
        return true;
      }
      seen.add(key);
    }
  } else if (isSeq(node)) {
    return node.items.some((item) => hasDuplicateMapKey(item));
  }
  return false;
}

/**
 * Parse openspec/config.yaml like `yaml.parse`, without the `lifecycle:` block.
 * Lifecycle config has its own strict reader (src/core/lifecycle.ts) that
 * reports problems inside it, such as duplicate keys, broken aliases, or a
 * repeated `lifecycle:` key, so none of those can block or drop the rest of
 * the config. Errors outside `lifecycle:` still throw.
 */
export function parseConfigYaml(content: string): any {
  const doc = parseDocument(content);
  const syntaxError = doc.errors.find((error) => error.code !== 'DUPLICATE_KEY');
  if (syntaxError) {
    throw syntaxError;
  }
  const lifecyclePairs = topLevelLifecyclePairs(doc);
  if (isMap(doc.contents) && lifecyclePairs.length > 0) {
    doc.contents.items = doc.contents.items.filter((pair) => !lifecyclePairs.includes(pair));
  }
  if (doc.errors.length > 0 && (lifecyclePairs.length === 0 || hasDuplicateMapKey(doc.contents))) {
    throw doc.errors[0];
  }
  return doc.toJS();
}

export const MAX_CONTEXT_SIZE = 50 * 1024; // 50KB hard limit, shared with the references index

/**
 * Build the warning for an artifact whose `rules:` list is not an array of
 * strings. Names the offending index and what YAML actually produced there, so
 * a config that silently loses an entire rule set can be fixed without
 * bisecting the list by hand. A bare `-` item containing an unquoted ": " is the
 * common cause: YAML reads it as a mapping, so the hint points at quoting.
 */
function describeRulesShapeError(artifactId: string, rules: unknown): string {
  const base = `Rules for '${artifactId}' must be an array of strings, ignoring this artifact's rules`;

  if (!Array.isArray(rules)) {
    return `${base}. rules.${artifactId} is ${describeYamlType(rules)}`;
  }

  const bad = rules
    .map((rule, index) => ({ rule, index }))
    .filter(({ rule }) => typeof rule !== 'string');

  if (bad.length === 0) {
    return base;
  }

  // Name every offending index with its own shape, so a mixed list does not
  // have to be re-bisected one item at a time.
  const details = bad
    .map(({ rule, index }) => `rules.${artifactId}[${index}] is ${describeYamlType(rule)}`)
    .join('; ');

  // A bare `-` item with an unquoted ": " is the common cause: YAML reads it as
  // a mapping. Say so rather than leaving the reader to work out the quoting.
  const hasMapping = bad.some(({ rule }) => rule !== null && typeof rule === 'object' && !Array.isArray(rule));
  const hint = hasMapping
    ? ' — an unquoted ": " makes YAML read the item as a key/value pair; quote the whole scalar to keep it a string.'
    : '';

  return `${base}. ${details}${hint}`;
}

/** Name a YAML value's shape in a warning, e.g. "a mapping" or "a number". */
function describeYamlType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'a nested list';
  const type = typeof value;
  if (type === 'object') return 'a mapping';
  if (type === 'number' || type === 'boolean') return `a ${type}`;
  return `a ${type}`;
}

/**
 * Read and parse openspec/config.yaml from project root.
 * Uses resilient parsing - validates each field independently using Zod safeParse.
 * Returns null if file doesn't exist.
 * Returns partial config if some fields are invalid (with warnings).
 *
 * Performance note (Jan 2025):
 * Benchmarks showed direct file reads are fast enough without caching:
 * - Typical config (1KB): ~0.5ms per read
 * - Large config (50KB): ~1.6ms per read
 * - Missing config: ~0.01ms per read
 * Config is read 1-2 times per command (schema resolution + instruction loading),
 * adding ~1-3ms total overhead. Caching would add complexity (mtime checks,
 * invalidation logic) for negligible benefit. Direct reads also ensure config
 * changes are reflected immediately without stale cache issues.
 *
 * @param projectRoot - The root directory of the project (where `openspec/` lives)
 * @returns Parsed config or null if file doesn't exist
 */
export function readProjectConfig(projectRoot: string): ProjectConfig | null {
  const configPath = resolveConfigFilePath(projectRoot);
  if (configPath === null) {
    return null; // No config is OK
  }

  try {
    const content = readFileSync(configPath, 'utf-8');
    const raw = parseConfigYaml(content);

    if (!raw || typeof raw !== 'object') {
      console.warn(`openspec/config.yaml is not a valid YAML object`);
      return null;
    }

    const config: Partial<ProjectConfig> = {};

    // Parse schema field using Zod
    const schemaField = z.string().min(1);
    const schemaResult = schemaField.safeParse(raw.schema);
    if (schemaResult.success) {
      config.schema = schemaResult.data;
    } else if (raw.schema !== undefined) {
      console.warn(`Invalid 'schema' field in config (must be non-empty string)`);
    }

    // Parse context field with size limit
    if (raw.context !== undefined) {
      const contextField = z.string();
      const contextResult = contextField.safeParse(raw.context);

      if (contextResult.success) {
        const contextSize = Buffer.byteLength(contextResult.data, 'utf-8');
        if (contextSize > MAX_CONTEXT_SIZE) {
          console.warn(
            `Context too large (${(contextSize / 1024).toFixed(1)}KB, limit: ${MAX_CONTEXT_SIZE / 1024}KB)`
          );
          console.warn(`Ignoring context field`);
        } else {
          config.context = contextResult.data;
        }
      } else {
        console.warn(`Invalid 'context' field in config (must be string)`);
      }
    }

    // Parse rules field using Zod
    if (raw.rules !== undefined) {
      const rulesField = z.record(z.string(), z.array(z.string()));

      // First check if it's an object structure (guard against null since typeof null === 'object')
      if (typeof raw.rules === 'object' && raw.rules !== null && !Array.isArray(raw.rules)) {
        // Artifact ids are intentionally not restricted to the built-in naming
        // convention, so keys such as "constructor" remain valid for custom
        // schemas. A null-prototype map preserves those keys as data without
        // letting "__proto__" mutate the lookup object's prototype.
        const parsedRules: Record<string, string[]> = Object.create(null);
        let hasValidRules = false;

        for (const [artifactId, rules] of Object.entries(raw.rules)) {
          const rulesArrayResult = z.array(z.string()).safeParse(rules);

          if (rulesArrayResult.success) {
            // Filter out empty strings
            const validRules = rulesArrayResult.data.filter((r) => r.length > 0);
            if (validRules.length > 0) {
              parsedRules[artifactId] = validRules;
              hasValidRules = true;
            }
            if (validRules.length < rulesArrayResult.data.length) {
              console.warn(
                `Some rules for '${artifactId}' are empty strings, ignoring them`
              );
            }
          } else {
            console.warn(describeRulesShapeError(artifactId, rules));
          }
        }

        if (hasValidRules) {
          config.rules = parsedRules;
        }
      } else {
        console.warn(`Invalid 'rules' field in config (must be object)`);
      }
    }

    const schemas = parseScopedSchemas(raw.schemas);
    if (schemas) {
      config.schemas = schemas;
    }

    const operations = parseOperations(raw.operations);
    if (operations) {
      config.operations = operations;
    }

    const references = parseDeclarationList(raw.references);
    if (references) {
      config.references = references;
    }

    // Parse store pointer field: an id or a valid map, or dropped with a warning.
    // (Root resolution does NOT use this parse — it uses readStorePointer
    // below, which errors on malformed pointers instead of dropping.)
    if (raw.store !== undefined) {
      if (parseStoreDeclaration(raw.store).kind === 'ok') {
        config.store = raw.store as ProjectConfig['store'];
      } else {
        console.warn(
          `Warning: ignoring invalid store: field in ${configPathForWarnings(projectRoot)} (must be a store id, or a map with id and checkout).`
        );
      }
    }

    // Parse githubCopilot preferences (only cloudAgent is recognized today).
    if (raw.githubCopilot !== undefined) {
      if (
        typeof raw.githubCopilot === 'object' &&
        raw.githubCopilot !== null &&
        !Array.isArray(raw.githubCopilot)
      ) {
        const cloudAgent = (raw.githubCopilot as Record<string, unknown>).cloudAgent;
        if (typeof cloudAgent === 'boolean') {
          config.githubCopilot = { cloudAgent };
        } else if (cloudAgent !== undefined) {
          console.warn(`Invalid 'githubCopilot.cloudAgent' field in config (must be a boolean)`);
        }
      } else {
        console.warn(`Invalid 'githubCopilot' field in config (must be an object)`);
      }
    }

    // Parse skillsScope: the team's choice of where this project's skills live.
    if (raw.skillsScope !== undefined) {
      if (raw.skillsScope === 'project' || raw.skillsScope === 'global') {
        config.skillsScope = raw.skillsScope;
      } else {
        console.warn(`Invalid 'skillsScope' field in config (must be "project" or "global")`);
      }
    }

    // Return partial config even if some fields failed
    return Object.keys(config).length > 0 ? (config as ProjectConfig) : null;
  } catch (error) {
    console.warn(
      `Warning: could not parse ${configPathForWarnings(projectRoot)} (${error instanceof Error ? error.message.split('\n')[0] : String(error)}); ignoring it.`
    );
    return null;
  }
}

/**
 * Warning-silent check for a config file that cannot be read or is not valid
 * YAML at all. `readProjectConfig` ignores such a file with a warning, so
 * `validate` uses this to fail instead and give CI a non-zero exit (#1892).
 */
export function readConfigParseError(
  projectRoot: string
): { kind: 'read' | 'parse'; filePath: string; message: string } | null {
  const filePath = resolveConfigFilePath(projectRoot);
  if (filePath === null) {
    return null;
  }
  const firstLine = (error: unknown) =>
    error instanceof Error ? error.message.split('\n')[0] : String(error);
  let content: string;
  try {
    content = readFileSync(filePath, 'utf-8');
  } catch (error) {
    return { kind: 'read', filePath, message: firstLine(error) };
  }
  try {
    parseConfigYaml(content);
    return null;
  } catch (error) {
    return { kind: 'parse', filePath, message: firstLine(error) };
  }
}

function configPathForWarnings(projectRoot: string): string {
  return resolveConfigFilePath(projectRoot) ?? path.join(projectRoot, 'openspec', 'config.yaml');
}

/**
 * Validate artifact IDs in rules against a set of valid artifact IDs.
 * Returns warnings for keys that don't match.
 *
 * Called two ways:
 * - Global `rules:` map: pass the union of artifact IDs across every
 *   available schema (a key is only unknown when it matches no artifact in
 *   ANY schema, since a change can use a different schema than the one
 *   active when the warning is produced). Omit `schemaName`.
 * - Schema-scoped `schemas.<name>.rules:` map: pass just that schema's own
 *   artifact IDs and its name, since scoped rules are only ever applied
 *   there - an unknown key can be reported precisely.
 *
 * @param rules - The rules object from config
 * @param validArtifactIds - Set of valid artifact IDs to check against
 * @param schemaName - When set, the warning is worded for this one schema
 *   instead of "any available schema"
 * @returns Array of warning messages for unknown artifact IDs
 */
export function validateConfigRules(
  rules: Record<string, string[]>,
  validArtifactIds: Set<string>,
  schemaName?: string
): string[] {
  const warnings: string[] = [];
  const scopeLabel = schemaName ? `schema '${schemaName}'` : 'any available schema';

  for (const artifactId of Object.keys(rules)) {
    if (!validArtifactIds.has(artifactId)) {
      const validIds = Array.from(validArtifactIds).sort().join(', ');
      warnings.push(
        `Unknown artifact ID in rules: "${artifactId}". ` +
          `It matches no artifact in ${scopeLabel}. Known artifact IDs: ${validIds}`
      );
    }
  }

  return warnings;
}

/**
 * Effective project context for a schema: the project-level `context`
 * followed by that schema's `schemas.<name>.context` override, if any. The
 * global field keeps applying everywhere it already did - the override is
 * additive, so existing single-schema projects are unaffected.
 */
export function resolveEffectiveContext(
  projectConfig: ProjectConfig | null,
  schemaName: string
): string | undefined {
  const globalContext = projectConfig?.context?.trim() || undefined;
  const scopedContext = projectConfig?.schemas?.[schemaName]?.context?.trim() || undefined;

  if (globalContext && scopedContext) {
    return `${globalContext}\n\n${scopedContext}`;
  }
  return globalContext ?? scopedContext;
}

/**
 * Effective rules for one artifact under a schema: the project-level
 * `rules.<artifactId>` entries followed by that schema's
 * `schemas.<name>.rules.<artifactId>` entries, if any. Additive for the same
 * reason as `resolveEffectiveContext` - the global map still means "applies
 * to this artifact everywhere".
 */
export function resolveEffectiveRules(
  projectConfig: ProjectConfig | null,
  schemaName: string,
  artifactId: string
): string[] | undefined {
  const globalRules =
    projectConfig?.rules && Object.hasOwn(projectConfig.rules, artifactId)
      ? projectConfig.rules[artifactId]
      : undefined;
  const scopedRules = projectConfig?.schemas?.[schemaName]?.rules;
  const scopedRulesForArtifact =
    scopedRules && Object.hasOwn(scopedRules, artifactId) ? scopedRules[artifactId] : undefined;

  const combined = [...(globalRules ?? []), ...(scopedRulesForArtifact ?? [])];
  return combined.length > 0 ? combined : undefined;
}

/**
 * Suggest valid schema names when user provides invalid schema.
 * Uses fuzzy matching to find similar names.
 *
 * @param invalidSchemaName - The invalid schema name from config
 * @param availableSchemas - List of available schemas with their type (built-in or project-local)
 * @returns Error message with suggestions and available schemas
 */
export function suggestSchemas(
  invalidSchemaName: string,
  availableSchemas: { name: string; isBuiltIn: boolean }[]
): string {
  // Simple fuzzy match: Levenshtein distance
  function levenshtein(a: string, b: string): number {
    const matrix: number[][] = [];
    for (let i = 0; i <= b.length; i++) {
      matrix[i] = [i];
    }
    for (let j = 0; j <= a.length; j++) {
      matrix[0][j] = j;
    }
    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1,
            matrix[i][j - 1] + 1,
            matrix[i - 1][j] + 1
          );
        }
      }
    }
    return matrix[b.length][a.length];
  }

  // Find closest matches (distance <= 3)
  const suggestions = availableSchemas
    .map((s) => ({ ...s, distance: levenshtein(invalidSchemaName, s.name) }))
    .filter((s) => s.distance <= 3)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3);

  const builtIn = availableSchemas.filter((s) => s.isBuiltIn).map((s) => s.name);
  const projectLocal = availableSchemas.filter((s) => !s.isBuiltIn).map((s) => s.name);

  let message = `Schema '${invalidSchemaName}' not found in openspec/config.yaml\n\n`;

  if (suggestions.length > 0) {
    message += `Did you mean one of these?\n`;
    suggestions.forEach((s) => {
      const type = s.isBuiltIn ? 'built-in' : 'project-local';
      message += `  - ${s.name} (${type})\n`;
    });
    message += '\n';
  }

  message += `Available schemas:\n`;
  if (builtIn.length > 0) {
    message += `  Built-in: ${builtIn.join(', ')}\n`;
  }
  if (projectLocal.length > 0) {
    message += `  Project-local: ${projectLocal.join(', ')}\n`;
  } else {
    message += `  Project-local: (none found)\n`;
  }

  message += `\nFix: Edit openspec/config.yaml and change 'schema: ${invalidSchemaName}' to a valid schema name`;

  return message;
}

// -----------------------------------------------------------------------------
// Store pointer (declared default store)
// -----------------------------------------------------------------------------

export type StoreCheckoutMode = 'shared' | 'dedicated';
export type StorePointerMalformed = 'unparseable' | 'non_string' | 'invalid_map';

export interface StorePointerRead {
  /** The declared store id, when present and valid. */
  value?: string;
  /** Set when the pointer cannot be trusted: the config file could not be
   * read as YAML, or the store key is present but is neither an id nor a
   * valid map. An empty or comments-only config is NOT malformed - it simply
   * has no pointer. */
  malformed?: StorePointerMalformed;
  /**
   * Which checkout of the declared store this project uses. `dedicated`
   * requires a binding for this project directory (see store/binding.ts).
   * Absent means `shared`: the globally registered checkout.
   */
  checkout?: StoreCheckoutMode;
  /** Absolute path of the config file actually read, or null when none exists. */
  filePath: string | null;
}

export type StoreDeclaration =
  | { kind: 'ok'; id: string; checkout?: StoreCheckoutMode }
  | { kind: 'non_string' }
  | { kind: 'invalid_map' };

/**
 * The two shapes of `store:`. A plain id means the registered checkout. The
 * map form keeps store settings under `store:`, and a CLI that predates it
 * refuses the map instead of quietly using the shared checkout. Strict: an
 * unknown key or value is an error, never a default.
 */
export function parseStoreDeclaration(value: unknown): StoreDeclaration {
  if (typeof value === 'string') {
    return { kind: 'ok', id: value };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { kind: 'non_string' };
  }
  const { id, checkout, ...unknown } = value as Record<string, unknown>;
  if (
    typeof id !== 'string' ||
    Object.keys(unknown).length > 0 ||
    (checkout !== undefined && checkout !== 'shared' && checkout !== 'dedicated')
  ) {
    return { kind: 'invalid_map' };
  }
  return { kind: 'ok', id, ...(checkout ? { checkout } : {}) };
}

/**
 * Warning-silent targeted read of the `store:` pointer. Used by root
 * resolution (which must not re-emit the resilient parser's field
 * warnings) and by `openspec init`'s pointer guard. Unlike
 * `readProjectConfig`, a malformed value is REPORTED, not dropped —
 * a dropped pointer would silently flip where work lands.
 */
export function readStorePointer(projectRoot: string): StorePointerRead {
  const configPath = resolveConfigFilePath(projectRoot);
  if (configPath === null) {
    return { filePath: null };
  }

  try {
    const raw = parseConfigYaml(readFileSync(configPath, 'utf-8'));
    // Empty, comments-only, or non-mapping configs carry no pointer;
    // they are imperfect, not malformed (readProjectConfig owns the
    // field warnings for those).
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { filePath: configPath };
    }
    const value = (raw as Record<string, unknown>).store;
    if (value === undefined) {
      return { filePath: configPath };
    }
    const declaration = parseStoreDeclaration(value);
    if (declaration.kind !== 'ok') {
      return { malformed: declaration.kind, filePath: configPath };
    }
    return {
      value: declaration.id,
      ...(declaration.checkout ? { checkout: declaration.checkout } : {}),
      filePath: configPath,
    };
  } catch {
    return { malformed: 'unparseable', filePath: configPath };
  }
}

/** Shared .yaml/.yml probe used by readProjectConfig and readStorePointer. */
export function resolveConfigFilePath(projectRoot: string): string | null {
  const yamlPath = path.join(projectRoot, 'openspec', 'config.yaml');
  if (existsSync(yamlPath)) {
    return yamlPath;
  }
  const ymlPath = path.join(projectRoot, 'openspec', 'config.yml');
  return existsSync(ymlPath) ? ymlPath : null;
}

/** Human rendering of a malformed pointer reason, shared by every surface. */
export function storePointerProblem(reason: StorePointerMalformed): string {
  switch (reason) {
    case 'unparseable':
      return 'the config file could not be read as YAML';
    case 'non_string':
      return 'the store key must be a store id, or a map with id and checkout';
    case 'invalid_map':
      return "a store map needs an id, and may only add checkout set to 'shared' or 'dedicated'";
  }
}

/** The edit that repairs a malformed pointer, shared by every surface. */
export function storePointerFix(reason: StorePointerMalformed, filePath: string): string {
  switch (reason) {
    case 'unparseable':
      return `Fix the YAML syntax in ${filePath}.`;
    case 'non_string':
      return `Edit ${filePath} so the store key is a registered store id, or remove it.`;
    case 'invalid_map':
      return `Edit ${filePath} so store is an id, or a map with id and an optional checkout ('shared' or 'dedicated').`;
  }
}

export interface OpenSpecDirClassification {
  /**
   * True when openspec/specs or openspec/changes exists as a directory
   * that is not itself a store root.
   */
  hasPlanningShape: boolean;
  pointer: StorePointerRead;
}

/**
 * One classification for "real root vs config-only pointer dir", shared
 * by root resolution and the init pointer guard so they can never
 * disagree (slice 3.2).
 *
 * A specs/ or changes/ directory carrying store metadata is a store at
 * the recommended `~/openspec/<id>` layout whose id is `specs` or
 * `changes`, not planning content of the directory above it. Counting it
 * would make $HOME the phantom root the qualifying walk exists to prevent.
 */
export function classifyOpenSpecDir(projectRoot: string): OpenSpecDirClassification {
  const openspecDir = path.join(projectRoot, 'openspec');
  const hasPlanningShape =
    isPlanningDirectorySync(path.join(openspecDir, 'specs')) ||
    isPlanningDirectorySync(path.join(openspecDir, 'changes'));
  return { hasPlanningShape, pointer: readStorePointer(projectRoot) };
}

function isPlanningDirectorySync(candidatePath: string): boolean {
  return isDirectorySync(candidatePath) && !existsSync(getStoreMetadataPath(candidatePath));
}

function isDirectorySync(candidatePath: string): boolean {
  try {
    return statSync(candidatePath).isDirectory();
  } catch {
    return false;
  }
}
