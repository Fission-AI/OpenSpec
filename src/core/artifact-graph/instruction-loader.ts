import * as fs from 'node:fs';
import * as path from 'node:path';
import { getSchemaDir, loadSchemaFromDir, listSchemasWithInfo } from './resolver.js';
import { readWorkingSpecs, type WorkingSpecs } from '../working-specs.js';
import { ArtifactGraph } from './graph.js';
import { detectCompleted } from './state.js';
import {
  isSpecsArtifactPath,
  resolveArtifactOutputPath,
  resolveArtifactOutputs,
} from './outputs.js';
import {
  formatUnknownChangeMetadataKeysMessage,
  loadChangePreset,
  readChangeMetadata,
  readUnknownChangeMetadataKeys,
  resolveChangeSchema,
} from '../../utils/change-metadata.js';
import { FileSystemUtils } from '../../utils/file-system.js';
import {
  buildActionContext,
  buildNextSteps,
  summarizePlanningHome,
  type ActionContext,
  type PlanningHomeSummary,
} from '../change-status-policy.js';
import { readProjectConfig, validateConfigRules, type ProjectConfig } from '../project-config.js';
import type { ReferenceIndexEntry } from '../references.js';
import type { PlanningHome } from '../planning-home.js';
import type { Preset } from '../presets/preset.js';
import { loadLinkedPresets } from '../presets/project.js';
import { combineSettings } from '../presets/settings.js';
import type { ChangeMetadata } from '../change-metadata/index.js';
import type { Artifact, CompletedSet } from './types.js';

// Session-level cache for validation warnings (avoid repeating same warnings)
const shownWarnings = new Set<string>();

/**
 * Error thrown when loading a template fails.
 */
export class TemplateLoadError extends Error {
  constructor(
    message: string,
    public readonly templatePath: string
  ) {
    super(message);
    this.name = 'TemplateLoadError';
  }
}

/**
 * Change context containing graph, completion state, and metadata.
 */
export interface ChangeContext {
  /** Specs in the selected working copy, separate from generated change artifacts. */
  workingSpecs?: WorkingSpecs;
  /** The artifact dependency graph */
  graph: ArtifactGraph;
  /** Set of completed artifact IDs */
  completed: CompletedSet;
  /** Schema name being used */
  schemaName: string;
  /** Folder of the schema being used. Schemas in different places can share a name. */
  schemaDir: string;
  /** The preset this change uses, if any */
  preset?: Preset;
  /** Change name */
  changeName: string;
  /** Path to the change directory */
  changeDir: string;
  /** Project root directory */
  projectRoot: string;
  /** Resolved planning home for this change */
  planningHome?: PlanningHome;
  /** Parsed change metadata, when present */
  metadata?: ChangeMetadata;
  /** Non-fatal metadata diagnostics for text and JSON command surfaces */
  warnings?: string[];
  /**
   * Artifact IDs counted as complete only because the change declares
   * skip_specs, not because their files exist. Kept separate so status can
   * render them as skipped rather than done.
   */
  skippedArtifacts?: Set<string>;
}

export interface LoadChangeContextOptions {
  changeDir?: string;
  planningHome?: PlanningHome;
  /** Pre-read project config; suppresses schema resolution's fallback config read. */
  projectConfig?: ProjectConfig | null;
}

/**
 * Enriched instructions for creating an artifact.
 */
export interface ArtifactInstructions {
  /** Specs in the selected working copy, separate from generated change artifacts. */
  workingSpecs?: WorkingSpecs;
  /** Change name */
  changeName: string;
  /** Artifact ID */
  artifactId: string;
  /** Schema name */
  schemaName: string;
  /** Name of the preset this change uses, if any */
  preset?: string;
  /** Full path to change directory */
  changeDir: string;
  /** Resolved planning home for this change */
  planningHome?: PlanningHomeSummary;
  /** Output path pattern (e.g., "proposal.md") */
  outputPath: string;
  /** Absolute output path or glob pattern resolved under the change directory */
  resolvedOutputPath: string;
  /** Existing concrete output files for this artifact */
  existingOutputPaths: string[];
  /** Artifact description */
  description: string;
  /** Guidance on how to create this artifact (from schema instruction field) */
  instruction: string | undefined;
  /** Project context from config (constraints/background for AI, not to be included in output) */
  context: string | undefined;
  /** Artifact-specific rules from config (constraints for AI, not to be included in output) */
  rules: string[] | undefined;
  /** Referenced-store index (read-only upstream context; omitted when no references are declared) */
  references?: ReferenceIndexEntry[];
  /** Template content (structure to follow - this IS the output format) */
  template: string;
  /** Dependencies with completion status and paths */
  dependencies: DependencyInfo[];
  /** Artifacts that become available after completing this one */
  unlocks: string[];
  /** True when the change declares skip_specs and this artifact is skipped */
  skipped?: boolean;
  /** Present only when skipped: tells the consumer not to create the artifact */
  warning?: string;
  /** Non-fatal metadata diagnostics */
  warnings?: string[];
}

/**
 * Warning attached to instructions for an artifact skipped via skip_specs.
 * Carried in the JSON payload too, so agents driving the CLI with --json see
 * the same do-not-create signal as the text output.
 */
export const SKIP_SPECS_INSTRUCTIONS_WARNING =
  'This change declares skip_specs: true in .openspec.yaml (no spec-level behavior changes), so this artifact is skipped.\n' +
  'Do not create spec files - they will conflict with that marker. If requirements now change, remove skip_specs from .openspec.yaml and rerun this command.';

/**
 * Dependency information including path and description.
 */
export interface DependencyInfo {
  /** Artifact ID */
  id: string;
  /** Whether the dependency is completed */
  done: boolean;
  /** Relative output path of the dependency (e.g., "proposal.md") */
  path: string;
  /** Description of the dependency artifact */
  description: string;
  /** True when the dependency is satisfied via skip_specs - no files exist to read */
  skipped?: boolean;
}

/**
 * Status of a single artifact in the workflow.
 */
export interface ArtifactStatus {
  /** Artifact ID */
  id: string;
  /** Output path pattern */
  outputPath: string;
  /** Status: done, skipped (via skip_specs), ready, or blocked */
  status: 'done' | 'skipped' | 'ready' | 'blocked';
  /** Artifact IDs this artifact directly requires (its `requires` edges).
   * Present for every status so callers can compute the transitive required
   * set even when the artifact is already `done` (file-existence status does
   * not imply its dependencies exist). */
  requires: string[];
  /** Missing dependencies (only for blocked) */
  missingDeps?: string[];
}

/**
 * Formatted change status.
 */
export interface ChangeStatus {
  /** Specs in the selected working copy, separate from generated change artifacts. */
  workingSpecs?: WorkingSpecs;
  /** Change name */
  changeName: string;
  /** Schema name */
  schemaName: string;
  /** Name of the preset this change uses, if any */
  preset?: string;
  /** Planning home facts (generated skills derive the archive dir
   * from planningHome.changesDir - a published agent contract). */
  planningHome?: PlanningHomeSummary;
  /** Full path to the change root */
  changeRoot: string;
  /** Absolute artifact path details keyed by artifact ID */
  artifactPaths: Record<string, ArtifactPathSummary>;
  /** Plain-language next steps for users and agents */
  nextSteps: string[];
  /** Machine-readable action constraints for agents */
  actionContext: ActionContext;
  /** Whether all planning artifacts are complete */
  isPlanningComplete: boolean;
  /** Compatibility alias for isPlanningComplete */
  isComplete: boolean;
  /** Artifact IDs required before apply phase (from schema's apply.requires) */
  applyRequires: string[];
  /** Status of each artifact */
  artifacts: ArtifactStatus[];
  /** Non-fatal metadata diagnostics */
  warnings?: string[];
}

export interface ArtifactPathSummary {
  outputPath: string;
  resolvedOutputPath: string;
  existingOutputPaths: string[];
}

/**
 * Loads a template from a schema's templates directory.
 *
 * @param schemaName - Schema name (e.g., "spec-driven")
 * @param templatePath - Relative path within the templates directory (e.g., "proposal.md")
 * @param projectRoot - Optional project root for project-local schema resolution
 * @returns The template content
 * @throws TemplateLoadError if the template cannot be loaded
 */
export function loadTemplate(
  schemaName: string,
  templatePath: string,
  projectRoot?: string
): string {
  const schemaDir = getSchemaDir(schemaName, projectRoot);
  if (!schemaDir) {
    throw new TemplateLoadError(
      `Schema '${schemaName}' not found`,
      templatePath
    );
  }

  return loadTemplateFromDir(schemaDir, templatePath);
}

/** Loads a template from the templates directory of the schema in `schemaDir`. */
function loadTemplateFromDir(schemaDir: string, templatePath: string): string {
  const templatesDir = path.join(schemaDir, 'templates');
  const templatePathOnDisk = path.join(templatesDir, templatePath);

  try {
    FileSystemUtils.assertPathWithin(templatesDir, templatePathOnDisk);
  } catch (error) {
    throw new TemplateLoadError(
      error instanceof Error ? error.message : String(error),
      templatePathOnDisk
    );
  }

  if (!fs.existsSync(templatePathOnDisk)) {
    throw new TemplateLoadError(
      `Template not found: ${templatePathOnDisk}`,
      templatePathOnDisk
    );
  }

  const fullPath = FileSystemUtils.canonicalizeExistingPath(templatePathOnDisk);

  try {
    return fs.readFileSync(fullPath, 'utf-8');
  } catch (err) {
    const ioError = err instanceof Error ? err : new Error(String(err));
    throw new TemplateLoadError(
      `Failed to read template: ${ioError.message}`,
      fullPath
    );
  }
}

/**
 * Loads change context combining graph and completion state.
 *
 * Schema resolution order:
 * 1. Explicit schemaName parameter (if provided)
 * 2. Schema of the preset in .openspec.yaml metadata (if it names one)
 * 3. Schema from .openspec.yaml metadata (if exists in change directory)
 * 4. Default 'spec-driven'
 *
 * @param projectRoot - Project root directory
 * @param changeName - Change name
 * @param schemaName - Optional schema name override. If not provided, auto-detected from metadata.
 * @returns Change context with graph, completed set, and metadata
 */
export function loadChangeContext(
  projectRoot: string,
  changeName: string,
  schemaName?: string,
  options: LoadChangeContextOptions = {}
): ChangeContext {
  const changeDir = FileSystemUtils.canonicalizeExistingPath(
    options.changeDir ?? path.join(projectRoot, 'openspec', 'changes', changeName)
  );

  const preset = loadChangePreset(changeDir, projectRoot); // First, for its clearer errors.
  const metadata = readChangeMetadata(changeDir, projectRoot) ?? undefined;
  const unknownMetadataKeys = readUnknownChangeMetadataKeys(changeDir);
  const warnings =
    unknownMetadataKeys.length > 0
      ? [formatUnknownChangeMetadataKeysMessage(unknownMetadataKeys)]
      : [];
  const schema = resolveChangeSchema(changeDir, schemaName, projectRoot, {
    metadata: metadata ?? null,
    projectConfig: options.projectConfig,
  });

  const definition = loadSchemaFromDir(schema.dir);
  const graph = ArtifactGraph.fromSchema(definition);
  const completed = detectCompleted(graph, changeDir);
  const workingSpecs = readWorkingSpecs(projectRoot, changeDir, definition);
  if (workingSpecs?.issues.length) {
    warnings.push(...workingSpecs.issues);
    completed.delete('proposal');
  }

  // A change that declares skip_specs has no spec deltas by design, so
  // artifacts generating into specs/ count as complete; otherwise the graph
  // would block their dependents (e.g. tasks) on files that must not exist.
  // Tracked separately so status renders them as skipped, not done.
  const skippedArtifacts = new Set<string>();
  if (metadata?.skip_specs) {
    for (const artifact of graph.getAllArtifacts()) {
      if (isSpecsArtifactPath(artifact.generates) && !completed.has(artifact.id)) {
        completed.add(artifact.id);
        skippedArtifacts.add(artifact.id);
      }
    }
  }

  return {
    graph,
    completed,
    schemaName: schema.name,
    schemaDir: schema.dir,
    ...(workingSpecs ? { workingSpecs } : {}),
    ...(preset ? { preset } : {}),
    changeName,
    changeDir,
    projectRoot,
    ...(options.planningHome ? { planningHome: options.planningHome } : {}),
    ...(metadata ? { metadata } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
    ...(skippedArtifacts.size > 0 ? { skippedArtifacts } : {}),
  };
}

/**
 * Generates enriched instructions for creating an artifact.
 *
 * Instruction injection order:
 * 1. <context> - Project context from config (if present)
 * 2. <rules> - Artifact-specific rules from config (if present)
 * 3. <template> - Schema's template content
 *
 * @param context - Change context
 * @param artifactId - Artifact ID to generate instructions for
 * @param projectRoot - Project root directory (for reading config)
 * @returns Enriched artifact instructions
 * @throws Error if artifact not found
 */
export interface GenerateInstructionsOptions {
  /** Pre-read project config; suppresses the internal read (no double read). */
  projectConfig?: ProjectConfig | null;
  /** Referenced-store index assembled at the command boundary. */
  references?: ReferenceIndexEntry[];
}

export function generateInstructions(
  context: ChangeContext,
  artifactId: string,
  projectRoot?: string,
  options: GenerateInstructionsOptions = {}
): ArtifactInstructions {
  const artifact = context.graph.getArtifact(artifactId);
  if (!artifact) {
    throw new Error(`Artifact '${artifactId}' not found in schema '${context.schemaName}'`);
  }

  const templateContent = loadTemplateFromDir(context.schemaDir, artifact.template);
  const dependencies = getDependencyInfo(artifact, context.graph, context.completed, context.skippedArtifacts);
  const unlocks = getUnlockedArtifacts(context.graph, artifactId);

  // Use projectRoot from context if not explicitly provided
  const effectiveProjectRoot = projectRoot ?? context.projectRoot;

  // Use the pre-read config when provided; otherwise read it here.
  let projectConfig = options.projectConfig ?? null;
  if (options.projectConfig === undefined && effectiveProjectRoot) {
    try {
      projectConfig = readProjectConfig(effectiveProjectRoot);
    } catch {
      // If config read fails, continue without config
    }
  }

  // Validate rules artifact IDs if config has rules (only once per session).
  // The rules map is global while each change can use a different schema, so a
  // key is only "unknown" when it matches no artifact in ANY available schema.
  const ruleWarnings: string[] = [];
  if (projectConfig?.rules) {
    const presets = effectiveProjectRoot ? loadLinkedPresets(effectiveProjectRoot) : [];
    const validArtifactIds = new Set([
      ...listSchemasWithInfo(effectiveProjectRoot ?? undefined).flatMap((s) => s.artifacts),
      ...presets.flatMap(presetArtifactIds),
    ]);
    if (context.workingSpecs) validArtifactIds.add('specs');
    ruleWarnings.push(...validateConfigRules(projectConfig.rules, validArtifactIds));
  }
  // A preset's rules are only for its own schema.
  const { preset } = context;
  if (preset?.settings.rules) {
    ruleWarnings.push(...findUnknownPresetRules(preset));
  }

  // Show each unique warning only once per session
  for (const warning of ruleWarnings) {
    if (!shownWarnings.has(warning)) {
      console.warn(warning);
      shownWarnings.add(warning);
    }
  }

  // Extract context and rules as separate fields (not prepended to template)
  const settings = combineSettings(preset, projectConfig);
  const configContext = settings?.context?.trim() || undefined;
  const rulesForArtifact =
    settings?.rules && Object.hasOwn(settings.rules, artifactId)
      ? settings.rules[artifactId]
      : undefined;
  const configRules = rulesForArtifact && rulesForArtifact.length > 0 ? rulesForArtifact : undefined;

  return {
    changeName: context.changeName,
    artifactId: artifact.id,
    ...(context.workingSpecs ? { workingSpecs: {
      ...context.workingSpecs,
      ...(settings?.rules?.specs?.length ? { rules: settings.rules.specs } : {}),
    } } : {}),
    schemaName: context.schemaName,
    ...(context.preset ? { preset: context.preset.name } : {}),
    changeDir: context.changeDir,
    planningHome: summarizePlanningHome(context.planningHome),
    outputPath: artifact.generates,
    resolvedOutputPath: resolveArtifactOutputPath(context.changeDir, artifact.generates),
    existingOutputPaths: resolveArtifactOutputs(context.changeDir, artifact.generates),
    description: artifact.description,
    instruction: artifact.instruction,
    context: configContext,
    rules: configRules,
    ...(options.references !== undefined ? { references: options.references } : {}),
    ...(context.warnings ? { warnings: context.warnings } : {}),
    ...(context.skippedArtifacts?.has(artifact.id)
      ? { skipped: true, warning: SKIP_SPECS_INSTRUCTIONS_WARNING }
      : {}),
    template: templateContent,
    dependencies,
    unlocks,
  };
}

/** Rule targets include the working specs even though they are inputs. */
function presetArtifactIds(preset: Preset): string[] {
  const schema = loadSchemaFromDir(preset.schema.dir);
  const ids = schema.artifacts.map(artifact => artifact.id);
  if (schema.workingSpecs) ids.push('specs');
  return ids;
}

/** One warning for each artifact ID in a preset's rules that its schema doesn't have. */
function findUnknownPresetRules(preset: Preset): string[] {
  const artifactIds = presetArtifactIds(preset);
  return Object.keys(preset.settings.rules ?? {})
    .filter((id) => !artifactIds.includes(id))
    .map(
      (id) =>
        `Preset '${preset.name}': Unknown artifact ID in rules: "${id}". ` +
        `The preset's schema, ${preset.schema.name}, has: ${artifactIds.join(', ')}`
    );
}

/**
 * Gets dependency info including paths and descriptions.
 */
function getDependencyInfo(
  artifact: Artifact,
  graph: ArtifactGraph,
  completed: CompletedSet,
  skippedArtifacts?: Set<string>
): DependencyInfo[] {
  return artifact.requires.map(id => {
    const depArtifact = graph.getArtifact(id);
    return {
      id,
      done: completed.has(id),
      path: depArtifact?.generates ?? id,
      description: depArtifact?.description ?? '',
      ...(skippedArtifacts?.has(id) ? { skipped: true } : {}),
    };
  });
}

/**
 * Gets artifacts that become available after completing the given artifact.
 *
 * `getAllArtifacts()` already yields the schema's declaration order, so the list
 * is returned as collected: sorting it alphabetically would have `unlocks` name
 * the artifacts in a different order than `status` recommends them.
 */
function getUnlockedArtifacts(graph: ArtifactGraph, artifactId: string): string[] {
  const unlocks: string[] = [];

  for (const artifact of graph.getAllArtifacts()) {
    if (artifact.requires.includes(artifactId)) {
      unlocks.push(artifact.id);
    }
  }

  return unlocks;
}

/**
 * Formats the status of all artifacts in a change.
 *
 * @param context - Change context
 * @returns Formatted change status
 */
export function formatChangeStatus(
  context: ChangeContext,
  options: { storeId?: string; implementationRoot?: string } = {}
): ChangeStatus {
  // Load schema to get apply phase configuration
  const schema = loadSchemaFromDir(context.schemaDir);
  const applyRequires = schema.apply?.requires ?? schema.artifacts.map(a => a.id);

  const artifacts = context.graph.getAllArtifacts();
  const ready = new Set(context.graph.getNextArtifacts(context.completed));
  const blocked = context.graph.getBlocked(context.completed);

  const artifactPaths: Record<string, ArtifactPathSummary> = {};
  const artifactStatuses: ArtifactStatus[] = artifacts.map(artifact => {
    artifactPaths[artifact.id] = {
      outputPath: artifact.generates,
      resolvedOutputPath: resolveArtifactOutputPath(context.changeDir, artifact.generates),
      existingOutputPaths: resolveArtifactOutputs(context.changeDir, artifact.generates),
    };

    if (context.skippedArtifacts?.has(artifact.id)) {
      return {
        id: artifact.id,
        outputPath: artifact.generates,
        status: 'skipped' as const,
        requires: artifact.requires,
      };
    }

    if (context.completed.has(artifact.id)) {
      return {
        id: artifact.id,
        outputPath: artifact.generates,
        status: 'done' as const,
        requires: artifact.requires,
      };
    }

    if (ready.has(artifact.id)) {
      return {
        id: artifact.id,
        outputPath: artifact.generates,
        status: 'ready' as const,
        requires: artifact.requires,
      };
    }

    return {
      id: artifact.id,
      outputPath: artifact.generates,
      status: 'blocked' as const,
      requires: artifact.requires,
      missingDeps: blocked[artifact.id] ?? [],
    };
  });

  // Sort by build order for consistent output
  const buildOrder = context.graph.getBuildOrder();
  const orderMap = new Map(buildOrder.map((id, idx) => [id, idx]));
  artifactStatuses.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));
  const isComplete = context.graph.isComplete(context.completed);
  const artifactIds = artifactStatuses.map((artifact) => artifact.id);

  return {
    changeName: context.changeName,
    schemaName: context.schemaName,
    ...(context.preset ? { preset: context.preset.name } : {}),
    planningHome: summarizePlanningHome(context.planningHome),
    changeRoot: context.changeDir,
    ...(context.workingSpecs ? { workingSpecs: context.workingSpecs } : {}),
    artifactPaths,
    isPlanningComplete: isComplete,
    isComplete,
    applyRequires,
    nextSteps: buildNextSteps({
      changeName: context.changeName,
      artifactStatuses,
      allArtifactsComplete: isComplete,
      ...(options.storeId ? { storeId: options.storeId } : {}),
    }),
    actionContext: buildActionContext({
      projectRoot: context.projectRoot,
      artifactIds,
      ...(options.storeId
        ? {
            store: {
              id: options.storeId,
              ...(options.implementationRoot
                ? { implementationRoot: options.implementationRoot }
                : {}),
            },
          }
        : {}),
    }),
    artifacts: artifactStatuses,
    ...(context.warnings ? { warnings: context.warnings } : {}),
  };
}
