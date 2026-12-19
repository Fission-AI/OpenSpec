/**
 * Update Command
 *
 * Refreshes OpenSpec skills and commands for configured tools.
 * Supports profile-aware updates, delivery changes, migration, and smart update detection.
 */

import path from 'path';
import chalk from 'chalk';
import ora from 'ora';
import { createRequire } from 'module';
import { FileSystemUtils } from '../utils/file-system.js';
import { getSkillReferenceTransformer, transformToSkillReferences } from '../utils/command-references.js';
import { AI_TOOLS, OPENSPEC_DIR_NAME } from './config.js';
import {
  getToolSkillStatus,
  getToolVersionStatus,
  getToolsWithSkillsDir,
  resolveToolSkillsDir,
  toolSupportsSkills,
  type ToolVersionStatus,
  formatIdeRestart,
} from './shared/index.js';
import { reconcileCommandFiles, formatKeptCommandFiles } from './shared/command-reconcile.js';
import { keepsProjectSkills, rememberProjectSkillsAndReport } from './project-skills-scope.js';
import { expectedSkillFiles, projectSkillText } from './skill-installer.js';
import {
  detectLegacyArtifacts,
  cleanupLegacyArtifacts,
  type LegacyCleanupOps,
  formatDeferredGlobalPromptSummary,
  formatCleanupSummary,
  formatDetectionSummary,
  findEditedLegacyGlobalPrompts,
  getLegacyGlobalPromptMatches,
  getLegacyWorkflowIdsForTool,
  getToolsFromLegacyArtifacts,
  legacyCleanupDeletesOnlyReleasedOutput,
  hasRepoLocalLegacyRemovals,
  omitGlobalLegacyPromptFiles,
  omitToolLegacyArtifacts,
  pickGlobalLegacyPromptFiles,
  type LegacyDetectionResult,
} from './legacy-cleanup.js';
import { isInteractive } from '../utils/interactive.js';
import { findStaleReleasedFiles, pruneEmptyParents } from './released-output-sweep.js';
import { cleanUpRetiredTools, formatRetiredToolCleanup } from './retired-tools.js';
import { getGlobalConfig, getGlobalConfigPath, serializeGlobalConfig, type Delivery, type Profile } from './global-config.js';
import { getProfileWorkflows, withRouter, SKILL_WORKFLOWS, CORE_WORKFLOWS } from './profiles.js';
import { formatOptionalWorkflowsNote, getOnboardingCommands } from './onboarding-commands.js';
import { getAvailableTools } from './available-tools.js';
import {
  getConfiguredToolsForProfileSync,
  getToolsNeedingProfileSync,
} from './profile-sync-drift.js';
import {
  scanInstalledWorkflows as scanInstalledWorkflowsShared,
  migrateIfNeeded as migrateIfNeededShared,
  computeProfileMigration,
  applyProfileMigration,
  findLegacyToolMigrations,
  planLegacyToolMigrations,
  migrateLegacyToolDirs,
  describeLegacyMigration,
  legacyMigrationNotice,
  keptInPlaceNotice,
  hasMovableContent,
  LEGACY_TOOL_ROOTS,
  type LegacyToolMigration,
} from './migration.js';
import {
  shouldReconcileCommandFilesForTool,
} from './command-surface.js';
import { normalizeGeneratedFile } from './shared/generated-fingerprint.js';
import { resolveSkillLinkDir, usesSharedSkills } from './shared/skill-paths.js';
import { isToolListed } from './shared-skill-target.js';
import { installSharedSkills, type SharedSkillInstallResult } from './shared/shared-skill-install.js';
import { DISK_VIEW, type FileView } from './file-view.js';
import { rememberProject } from './known-projects.js';
import {
  realFileOps,
  UpdatePlanRecorder,
  type UpdateFileOps,
  type UpdatePlan,
} from './update-plan.js';
import { includesGitHubCopilot, writeCopilotCloudFiles, removeCopilotCloudFiles, isCopilotCloudEnabled, readCopilotCloudOptIn, findUnmanagedCloudFiles, type CopilotCloudFileOps } from './github-copilot/cloud-agent.js';

const require = createRequire(import.meta.url);
const { version: OPENSPEC_VERSION } = require('../../package.json');

/**
 * Captures legacy migration side effects so update can refresh newly configured
 * tools and honor workflow subsets inferred from legacy Codex prompt filenames.
 */
type LegacyUpgradeResult = {
  newlyConfiguredTools: string[];
  workflowOverrides: Partial<Record<string, readonly (typeof SKILL_WORKFLOWS)[number][]>>;
  failedTools?: ToolFailure[];
  deferredGlobalCleanup?: LegacyDetectionResult;
  /**
   * Tools whose skill generation was skipped because another tool already owns
   * their shared skills root. Their repo-local legacy artifacts must be exempt
   * from immediate cleanup — no replacement was written to justify deleting them.
   */
  skippedSharedSkillTools?: string[];
};

type ToolFailure = { name: string; error: string; toolId?: string };

function throwIfUpdateFailed(failedTools: readonly ToolFailure[]): void {
  if (failedTools.length > 0) {
    throw new Error(`OpenSpec update failed for: ${failedTools.map((tool) => tool.name).join(', ')}`);
  }
}

/**
 * Options for the update command.
 */
export interface UpdateCommandOptions {
  /** Force update even when tools are up to date */
  force?: boolean;
  /**
   * Record what the update would change and write nothing. Set by `plan()`;
   * callers use that instead of passing this directly.
   */
  dryRun?: boolean;
}

/**
 * Scans installed workflow artifacts (skills and managed commands) across all configured tools.
 * Returns the union of detected workflow IDs that match ALL_WORKFLOWS.
 *
 * Wrapper around the shared migration module's scanInstalledWorkflows that accepts tool IDs.
 */
export function scanInstalledWorkflows(
  projectPath: string,
  toolIds: string[],
  view?: FileView
): string[] {
  const tools = toolIds
    .map((id) => AI_TOOLS.find((t) => t.value === id))
    .filter((t): t is NonNullable<typeof t> => t != null);
  return scanInstalledWorkflowsShared(projectPath, tools, view);
}

export class UpdateCommand {
  private readonly force: boolean;
  private readonly dryRun: boolean;
  private editedGlobalPromptsReported = false;
  private recorder: UpdatePlanRecorder | null = null;
  /** Whether a dry run reached a prompt that an interactive update shows. */
  private asks = false;
  /** Whether OpenSpec's skills are installed for this machine. */
  private hasGlobalSkills = false;
  /** The workflows the project update settled on, for the global refresh that follows it. */
  private settledWorkflows: readonly string[] | undefined;
  private globalPlan?: UpdatePlan['globalSkills'];
  private ops: UpdateFileOps = realFileOps;

  constructor(options: UpdateCommandOptions = {}) {
    this.force = options.force ?? false;
    this.dryRun = options.dryRun ?? false;
  }

  /**
   * Reports what `execute` would add, change or delete, writing nothing.
   *
   * Same code path as the real update: the plan is recorded by the write seam
   * the generation loop already goes through, so it cannot drift from it.
   */
  async plan(projectPath: string): Promise<UpdatePlan> {
    if (!this.dryRun) {
      throw new Error('plan() requires the update command to be constructed with dryRun: true');
    }
    await this.execute(projectPath);
    return {
      ...(this.recorder?.getPlan() ?? { changes: [], notes: [], failures: [] }),
      asks: this.asks,
      ...(this.globalPlan && { globalSkills: this.globalPlan }),
    };
  }

  /**
   * Whether to prompt the user now. Every prompt checks this first. A dry run
   * records the prompt in `asks` and carries on as a non-interactive update.
   */
  private shouldPrompt(): boolean {
    if (this.force) return false;
    if (this.dryRun) {
      this.asks = true;
      return false;
    }
    return isInteractive();
  }

  /** Prints progress on a real run, stays quiet while planning. */
  private log(...args: unknown[]): void {
    if (this.dryRun) return;
    console.log(...args);
  }

  /** A spinner on a real run, a no-op while planning. */
  private startSpinner(text: string): {
    succeed(text: string): void;
    fail(text: string): void;
    info(text: string): void;
  } {
    if (this.dryRun) {
      return { succeed: () => {}, fail: () => {}, info: () => {} };
    }
    return ora(text).start();
  }

  /**
   * Refreshes OpenSpec skills and commands for all configured tools,
   * regenerating artifacts according to the effective profile and delivery mode.
   *
   * @param projectPath - Path to the project root containing the openspec directory
   */
  async execute(projectPath: string): Promise<void> {
    await this.refresh(projectPath);
    if (this.force || (!this.dryRun && !isInteractive())) return;
    const { planWorkflowUpgrade, applyWorkflowUpgrade } = await import('./workflow-upgrade.js');
    const root = path.resolve(projectPath);
    const plan = await planWorkflowUpgrade(root);
    if (!plan) return;
    if (!this.shouldPrompt()) {
      this.recorder?.addNote('spec-workflow', plan.message);
      return;
    }
    const { confirm } = await import('@inquirer/prompts');
    this.log(plan.message);
    if (await confirm({ message: 'Edit specs during Propose for future changes?', default: false })) {
      const file = await applyWorkflowUpgrade(root, plan);
      this.log(`Updated ${file}. Share this file and update OpenSpec on other machines and in CI.`);
    }
  }

  private async refresh(projectPath: string): Promise<void> {
    const resolvedProjectPath = path.resolve(projectPath);
    const { projectHasOwnSkills, isHomeFolder, readGlobalSkills } = await import('./global-skills.js');
    let globalSkills: Awaited<ReturnType<typeof readGlobalSkills>> = { skills: [], agents: [] };
    try {
      globalSkills = await readGlobalSkills();
    } catch {
      // No readable global install: update the project as before.
    }
    this.hasGlobalSkills = globalSkills.skills.length > 0;
    if (!this.dryRun) rememberProject(resolvedProjectPath);
    this.settledWorkflows = undefined;
    this.globalPlan = undefined;
    this.asks = false;

    // With the global skills installed, update works from anywhere; a project is optional.
    // The home folder holds the global skills, so it is never updated as a project of its own.
    const hasProject =
      (await FileSystemUtils.directoryExists(path.join(resolvedProjectPath, OPENSPEC_DIR_NAME))) &&
      !(this.hasGlobalSkills && isHomeFolder(resolvedProjectPath));
    const hasProjectSkills = hasProject && projectHasOwnSkills(resolvedProjectPath);
    // Update refreshes the project's own skills or the global ones, never both.
    // A project keeps its own when it has them, when its config says so (an
    // empty profile leaves no files), or when they still sit under a tool's
    // old folder, which this update is about to move.
    const savedProjectScope = hasProject && keepsProjectSkills(resolvedProjectPath);
    const keepsOwnSkills =
      hasProject &&
      (hasProjectSkills ||
        savedProjectScope ||
        findLegacyToolMigrations(resolvedProjectPath).length > 0);
    const offersSwitch = hasProjectSkills && !savedProjectScope;
    const offersSetup = hasProject && !keepsOwnSkills && !this.hasGlobalSkills && process.env.OPENSPEC_SKILLS_SCOPE !== 'project';
    if (offersSwitch && this.shouldPrompt()) {
      const { select, confirm } = await import('@inquirer/prompts');
      const scope = await select({
        message: 'Where should OpenSpec keep this project’s skills?',
        choices: [
          { name: 'Keep in this project   Keep the skills in this repo.', value: 'project' },
          { name: 'Switch to global       Install the skills globally, for every project on this machine.', value: 'global' },
        ],
        default: 'project',
      });
      if (scope === 'project') {
        await rememberProjectSkillsAndReport(resolvedProjectPath);
      } else {
        const cloud = await isCopilotCloudEnabled(resolvedProjectPath);
        if (!cloud || await confirm({ message: 'Turn off hosted Copilot for this repo to switch to global skills?', default: false })) {
          const { InitCommand } = await import('./init.js');
          // Init already carries the project's tools over. Passing --tools here
          // would suppress the separate confirmation for edited global files.
          await new InitCommand({ scope, copilotCloud: cloud ? false : undefined }).execute(resolvedProjectPath);
          return;
        }
      }
    } else if (offersSetup && this.shouldPrompt()) {
      const { confirm } = await import('@inquirer/prompts');
      if (await confirm({ message: 'Set up OpenSpec skills for your coding tools on this machine?', default: false })) {
        const { InitCommand } = await import('./init.js');
        await new InitCommand({ scope: 'global' }).execute(resolvedProjectPath);
        return;
      }
    }
    if (keepsOwnSkills || !this.hasGlobalSkills) {
      await this.updateProject(projectPath);
      if (this.dryRun && !this.force && (offersSwitch || offersSetup)) {
        await this.refreshGlobalSkills(resolvedProjectPath, offersSetup ? 'setup' : 'switch');
      }
      // Skills in one tool's home folder alone can be what a release before 2.2 left there, not an install to point at.
      if (keepsOwnSkills && globalSkills.agents.includes('universal') && !this.dryRun) await this.mentionStaleGlobalSkills();
      return;
    }

    // A project that fails to update must not keep the global skills from being refreshed.
    let projectError: unknown;
    if (hasProject) {
      try {
        await this.updateProject(projectPath);
      } catch (error) {
        projectError = error;
      }
    }
    try {
      await this.refreshGlobalSkills(resolvedProjectPath);
    } catch (error) {
      // Both failed: the project's error must not be lost behind this one.
      if (projectError instanceof Error && error instanceof Error) {
        throw new Error(`${projectError.message}\n${error.message}`);
      }
      throw error;
    }
    if (projectError) throw projectError;
  }

  /**
   * The profile the project part of this run settled on, which a dry run has
   * not saved; outside a project, the saved one.
   */
  private globalWorkflows(): readonly string[] {
    const globalConfig = getGlobalConfig();
    return (
      this.settledWorkflows ??
      withRouter(getProfileWorkflows(globalConfig.profile ?? 'core', globalConfig.workflows)).filter((workflow) =>
        (SKILL_WORKFLOWS as readonly string[]).includes(workflow)
      )
    );
  }

  /**
   * A project that keeps its own skills leaves the global ones alone. When
   * those are out of date, say how to update them.
   */
  private async mentionStaleGlobalSkills(): Promise<void> {
    try {
      const { installGlobalSkills } = await import('./global-skills.js');
      const { unchanged } = await installGlobalSkills({
        workflows: this.globalWorkflows(),
        version: OPENSPEC_VERSION,
        dryRun: true,
      });
      if (!unchanged) {
        this.log(chalk.dim('Global skills are out of date. Run openspec update outside this project to update them.'));
      }
    } catch {
      // Only a hint: the project's update already succeeded.
    }
  }

  /** A scope choice can lead to init instead of the default project update. */
  private async refreshGlobalSkills(planRoot: string, preview?: 'switch' | 'setup'): Promise<void> {
    const { describeRemovedSkills, describeSkillsError, installGlobalSkills, supportsGlobalSkills } =
      await import('./global-skills.js');
    try {
      // A switch carries the project's tools over. First-time setup lets
      // the user choose tools later, so only the shared folder is known.
      const toolIds = preview === 'switch' ? getConfiguredToolsForProfileSync(planRoot) : undefined;
      if (toolIds?.some(id => !supportsGlobalSkills(id))) return;
      // A switch uses the original project, before any planned local updates.
      const migration = toolIds?.length ? computeProfileMigration(planRoot, getAvailableTools(planRoot)) : null;
      const result = await installGlobalSkills({
        toolIds,
        movesProject: preview === 'switch',
        workflows: migration?.workflows ?? this.globalWorkflows(),
        version: OPENSPEC_VERSION,
        overwriteEdits: this.force,
        rewriteCurrent: this.force,
        dryRun: this.dryRun,
      });
      if (this.dryRun) {
        if (result.unchanged) return;
        const needsApproval = !this.force && result.changes.some(file => file.edit !== 'clean');
        const write = preview || needsApproval ? 'possible' : 'definite';
        this.globalPlan = { write, changes: result.changes };
        if (preview === 'setup') this.globalPlan.toolSelectionPending = true;
        if (preview) return;
        const recorder = this.recorder ??= new UpdatePlanRecorder(planRoot);
        if (needsApproval) this.shouldPrompt();
        recorder.addNote('global-skills', needsApproval
          ? 'These global changes need your approval in a terminal:'
          : 'Update will refresh these global skills:');
        const removed = describeRemovedSkills(result.removedSkills, false);
        if (removed && !needsApproval) recorder.addNote('removed-skills', removed);
        return;
      }
      const count = result.skills.length;
      this.log(
        result.unchanged
          ? chalk.green(`✓ The ${count} skills for this machine are up to date (v${OPENSPEC_VERSION})`)
          : count > 0
            ? chalk.green(`✓ Updated the ${count} skills for this machine in ~/.agents/skills (v${OPENSPEC_VERSION})`)
            : chalk.yellow('Removed the skills for this machine: your profile has no workflows.')
      );
      // A profile with no workflows has its own line above.
      const removed = result.skills.length ? describeRemovedSkills(result.removedSkills) : undefined;
      if (removed) this.log(chalk.yellow(removed));
    } catch (error) {
      const message = `Could not update the skills for this machine: ${describeSkillsError(error)}`;
      // A plan reports what would fail; it does not fail itself.
      if (!this.dryRun) throw new Error(message);
      // Outside a project nothing has made the plan yet.
      (this.recorder ??= new UpdatePlanRecorder(planRoot)).addFailure('global-skills', message);
    }
  }

  private async updateProject(projectPath: string): Promise<void> {
    const resolvedProjectPath = path.resolve(projectPath);
    const openspecPath = path.join(resolvedProjectPath, OPENSPEC_DIR_NAME);
    this.legacyCleanupSkipped = false;

    if (this.dryRun) {
      this.recorder = new UpdatePlanRecorder(resolvedProjectPath);
      this.ops = this.recorder;
    }

    // 1. Check openspec directory exists
    if (!await FileSystemUtils.directoryExists(openspecPath)) {
      throw new Error(`No OpenSpec directory found. Run 'openspec init' first.`);
    }

    // 2. Migrate OpenSpec-managed skills left in renamed tool directories
    // (e.g. .kimi -> .kimi-code) so they stay detected and get refreshed,
    // then perform the one-time profile migration if needed before any
    // legacy upgrade generation.
    if (!this.dryRun) {
      for (const migration of migrateLegacyToolDirs(resolvedProjectPath)) {
        if (hasMovableContent(migration)) {
          this.log(chalk.dim(`Migrated ${describeLegacyMigration(migration)}: ${migration.from} → ${migration.to}`));
        }
        this.reportKeptInPlace(migration);
      }
    }
    // A dry run plans the same moves. Every later step reads `this.view` -
    // the disk in a real run, the tree as planned in a dry run - so it sees
    // the moved files exactly as the real update would.
    if (this.dryRun) {
      await this.planLegacyToolMoves(resolvedProjectPath, 'before-generation');
    }
    const declinedMigrations = await this.offerConsentedLegacyMigrations(resolvedProjectPath);

    // Use detected tool directories to preserve existing opsx skills/commands.
    const detectedTools = getAvailableTools(resolvedProjectPath, this.view);
    if (!this.dryRun) {
      migrateIfNeededShared(resolvedProjectPath, detectedTools);
    }

    // 3. Read global config for profile/delivery. A dry run plans the one-time
    //    profile migration's save instead of making it, and resolves against
    //    the config that save would leave — otherwise the preview would plan
    //    for a different profile than the real update acts on.
    let globalConfig = getGlobalConfig();
    if (this.recorder) {
      const migration = computeProfileMigration(resolvedProjectPath, detectedTools, this.view);
      if (migration) {
        globalConfig = applyProfileMigration(migration);
        await this.recorder.writeFile(
          getGlobalConfigPath(),
          serializeGlobalConfig(globalConfig),
          'openspec'
        );
      }
    }
    const profile = globalConfig.profile ?? 'core';
    const delivery: Delivery = globalConfig.delivery ?? 'both';
    const profileWorkflows = withRouter(getProfileWorkflows(profile, globalConfig.workflows));
    const desiredWorkflows = profileWorkflows.filter((workflow): workflow is (typeof SKILL_WORKFLOWS)[number] =>
      (SKILL_WORKFLOWS as readonly string[]).includes(workflow)
    );
    this.settledWorkflows = desiredWorkflows;

    // 4. Detect and handle legacy artifacts + upgrade legacy tools using effective config
    const legacyUpgrade = await this.handleLegacyCleanup(
      resolvedProjectPath,
      desiredWorkflows,
      delivery
    );
    const {
      newlyConfiguredTools,
      workflowOverrides: legacyWorkflowOverrides,
      deferredGlobalCleanup,
      failedTools: legacyUpgradeFailures = [],
    } = legacyUpgrade;

    // 4b. Tools OpenSpec no longer supports: remove what earlier releases
    //     generated for them, keep what the user edited, and say so.
    for (const retired of await cleanUpRetiredTools(resolvedProjectPath, {
      view: this.view,
      remove: (fullPath) => this.ops.removeFile(fullPath, 'openspec'),
      prune: !this.dryRun,
    })) {
      // Said when something was removed (or on --force); a project whose only
      // retired-tool files are edited ones isn't told again on every run.
      if (retired.removed.length === 0 && !this.force) continue;
      const successorSetUp = getConfiguredToolsForProfileSync(resolvedProjectPath, this.view).includes(retired.tool.successor);
      const [headline, ...detail] = formatRetiredToolCleanup(retired, successorSetUp);
      this.log(chalk.yellow(headline));
      for (const line of detail) this.log(chalk.dim(line));
    }

    // 5. Find configured tools
    const configuredTools = getConfiguredToolsForProfileSync(resolvedProjectPath, this.view);
    const configuredAndNewTools = [...new Set([...configuredTools, ...newlyConfiguredTools])];

    if (configuredTools.length === 0 && newlyConfiguredTools.length === 0) {
      if (deferredGlobalCleanup) {
        await this.performDeferredGlobalPromptCleanup(resolvedProjectPath, deferredGlobalCleanup);
      }
      if (this.stopIfUpdateFailed(legacyUpgradeFailures)) return;
      if (declinedMigrations.length > 0) {
        // Not an unconfigured project — a configured one the user chose to
        // leave in its former directory. Saying "run init" would be wrong.
        for (const migration of declinedMigrations) {
          this.log(
            chalk.yellow(
              `Nothing to update: this project's OpenSpec files are still in ${migration.from}/, ` +
                `which OpenSpec no longer writes.`
            )
          );
          this.log(
            chalk.dim(`Re-run "openspec update" and accept the move to ${migration.to}/ to resume updates.`)
          );
        }
        return;
      }
      await this.syncCopilotCloudFiles(resolvedProjectPath, configuredAndNewTools);
      if (this.hasGlobalSkills) return;
      this.log(chalk.yellow('No configured tools found.'));
      this.log(chalk.dim('Run "openspec init" to set up tools.'));
      return;
    }

    // 6. Check version status for all configured tools, against the same workflow set
    //    the generation loop below writes — otherwise a legacy-upgraded tool would be
    //    fingerprinted against commands it was never given.
    const toolStatuses = configuredTools.map((toolId) =>
      getToolVersionStatus(resolvedProjectPath, toolId, OPENSPEC_VERSION, {
        workflows: legacyWorkflowOverrides[toolId] ?? desiredWorkflows,
        view: this.view,
      })
    );
    const statusByTool = new Map(toolStatuses.map((status) => [status.toolId, status] as const));

    // 7. Smart update detection
    const toolsNeedingVersionUpdate = toolStatuses
      .filter((s) => s.needsUpdate)
      .map((s) => s.toolId);
    const toolsNeedingConfigSync = getToolsNeedingProfileSync(
      resolvedProjectPath,
      desiredWorkflows,
      delivery,
      configuredTools,
      this.view
    );
    const toolsWithDriftedSkills = this.findToolsWithDriftedSkills(
      resolvedProjectPath,
      configuredTools,
      (toolId) => legacyWorkflowOverrides[toolId] ?? desiredWorkflows
    );
    const toolsToUpdateSet = new Set<string>([
      ...toolsNeedingVersionUpdate,
      ...toolsNeedingConfigSync,
      ...toolsWithDriftedSkills,
    ]);
    const toolsUpToDate = toolStatuses.filter((s) => !toolsToUpdateSet.has(s.toolId));

    if (!this.force && toolsToUpdateSet.size === 0 && newlyConfiguredTools.length === 0) {
      if (deferredGlobalCleanup) {
        await this.performDeferredGlobalPromptCleanup(resolvedProjectPath, deferredGlobalCleanup);
      }
      // Tools are current, but an earlier release may still have left files
      // behind that nothing reads any more.
      // Kept copies were reported when they were first left in place; an
      // up-to-date run does not repeat that on every invocation.
      await this.removeEarlierReleaseLeftovers(
        resolvedProjectPath,
        [],
        legacyUpgradeFailures.length > 0,
        false
      );
      // All tools are up to date
      this.displayUpToDateMessage(toolStatuses);
      await this.syncCopilotCloudFiles(resolvedProjectPath, configuredAndNewTools);

      // Still check for new tool directories and extra workflows
      this.detectNewTools(resolvedProjectPath, configuredTools);
      this.displayProfileNotes(resolvedProjectPath, configuredTools, desiredWorkflows, profile);
      this.displaySetupNotes(configuredTools);
      this.stopIfUpdateFailed(legacyUpgradeFailures);
      return;
    }

    // 8. Display update plan
    if (this.force) {
      this.log(`Force updating ${configuredTools.length} tool(s): ${configuredTools.join(', ')}`);
    } else if (toolsToUpdateSet.size === 0) {
      this.log('No additional refresh needed after legacy migration.');
    } else {
      this.displayUpdatePlan(
        [...toolsToUpdateSet],
        statusByTool,
        toolsUpToDate,
        new Set(toolsWithDriftedSkills)
      );
    }
    this.log();

    // 9. (Skills only: there is no command delivery to decide.)
    // 10. Update tools (all if force, otherwise only those needing update)
    const toolsToUpdate = this.force ? configuredTools : [...toolsToUpdateSet];
    const updatedTools: string[] = [];
    const updatedToolIds: string[] = [];
    const failedTools: ToolFailure[] = [...legacyUpgradeFailures];
    let removedCommandCount = 0;
    const leftCommandFiles = { kept: [] as string[], unchecked: [] as string[] };
    let removedSkillCount = 0;
    let removedDeselectedSkillCount = 0;

    // Every tool's project skills are one shared copy in `.agents/skills/`:
    // written once for all set-up tools, before any tool's former-root move
    // (which needs it in place).
    const sharedInstall = await this.installSharedSkillsForRun(
      resolvedProjectPath,
      configuredAndNewTools,
      toolsToUpdate,
      (toolId) => legacyWorkflowOverrides[toolId] ?? desiredWorkflows
    );
    if (sharedInstall.writtenSkillCount === 0) {
      removedSkillCount += sharedInstall.removedSkillCount;
    } else {
      removedDeselectedSkillCount += sharedInstall.removedSkillCount;
    }

    for (const toolId of toolsToUpdate) {
      const tool = AI_TOOLS.find((t) => t.value === toolId);
      if (!tool || !toolSupportsSkills(tool)) continue;

      const spinner = this.startSpinner(`Updating ${tool.name}...`);

      try {
        const toolWorkflows = legacyWorkflowOverrides[tool.value] ?? desiredWorkflows;
        const ownFolderError = sharedInstall.toolFailures.get(tool.value);
        if (ownFolderError) throw ownFolderError;


        // Delete command files if delivery is skills-only
        if (shouldReconcileCommandFilesForTool(tool.value)) {
          const reconciled = await reconcileCommandFiles(resolvedProjectPath, toolId, toolWorkflows, {
            view: this.view,
            remove: (fullPath) => this.ops.removeFile(fullPath, toolId),
          });
          removedCommandCount += reconciled.removed.length;
          leftCommandFiles.kept.push(...reconciled.kept);
          leftCommandFiles.unchecked.push(...reconciled.unchecked);
          // The folders those files sat in, once nothing else is left in them.
          if (!this.dryRun) {
            await pruneEmptyParents(resolvedProjectPath, reconciled.removed.map((rel) => FileSystemUtils.toPosixPath(rel)));
          }
        }

        spinner.succeed(`Updated ${tool.name}`);
        updatedTools.push(tool.name);
        updatedToolIds.push(tool.value);
        if (!this.dryRun) {
          for (const migration of migrateLegacyToolDirs(
            resolvedProjectPath,
            [tool.value],
            'after-generation'
          )) {
            if (hasMovableContent(migration)) {
              this.log(chalk.dim(`Migrated ${describeLegacyMigration(migration)}: ${migration.from} → ${migration.to}`));
            }
            this.reportKeptInPlace(migration);
          }
        } else {
          await this.planLegacyToolMoves(resolvedProjectPath, 'after-generation', [tool.value]);
        }
      } catch (error) {
        spinner.fail(`Failed to update ${tool.name}`);
        const message = error instanceof Error ? error.message : String(error);
        failedTools.push({ name: tool.name, error: message });
        // A dry run reports the failure in the plan rather than throwing it:
        // one broken tool must not cost the caller the other tools' changes.
        this.recorder?.addFailure(tool.value, message);
      }
    }

    await this.removeEarlierReleaseLeftovers(
      resolvedProjectPath,
      updatedToolIds,
      failedTools.length > 0
    );

    if (deferredGlobalCleanup) {
      await this.performDeferredGlobalPromptCleanup(resolvedProjectPath, deferredGlobalCleanup);
    }

    // 11. Summary
    this.log();
    if (updatedTools.length > 0) {
      this.log(chalk.green(`✓ Updated: ${updatedTools.join(', ')} (v${OPENSPEC_VERSION})`));
    }
    if (failedTools.length > 0) {
      this.log(chalk.red(`✗ Failed: ${failedTools.map(f => `${f.name} (${f.error})`).join(', ')}`));
    }
    if (removedCommandCount > 0) {
      this.log(chalk.dim(`Removed: ${removedCommandCount} command ${removedCommandCount === 1 ? 'file' : 'files'} (OpenSpec 2.0 installs skills only)`));
    }
    for (const [headline, ...detail] of formatKeptCommandFiles(leftCommandFiles)) {
      this.log(chalk.yellow(headline));
      for (const line of detail) {
        this.log(chalk.dim(line));
      }
    }
    if (removedSkillCount > 0) {
      this.log(chalk.dim(`Removed: ${removedSkillCount} skill directories`));
    }

    if (removedDeselectedSkillCount > 0) {
      this.log(chalk.dim(`Removed: ${removedDeselectedSkillCount} skill directories (deselected workflows)`));
    }

    // 12. Show onboarding message for newly configured tools from legacy upgrade.
    // Each tool gets its documented skill invocation, and disagreements fall
    // back to naming the skill.
    if (newlyConfiguredTools.length > 0) {
      const referenceFor = (command: string): string => {
        const neutralForm = `the ${transformToSkillReferences(command).slice(1)} skill`;
        const forms = new Set(
          newlyConfiguredTools.map((toolId) => getSkillReferenceTransformer(toolId)(command))
        );
        return forms.size === 1 ? [...forms][0] : neutralForm;
      };
      // Only hint at workflows these tools actually received. A legacy upgrade
      // can install a narrower set than the profile (inferred Codex prompts).
      const installedWorkflows = [
        ...new Set(
          newlyConfiguredTools.flatMap(
            (toolId) => legacyWorkflowOverrides[toolId] ?? desiredWorkflows
          )
        ),
      ];
      const entries: Array<[string, string]> = getOnboardingCommands(installedWorkflows).map(
        ({ command, description }) => [referenceFor(command), description]
      );
      this.log();
      if (entries.length > 0) {
        const width = Math.max(...entries.map(([reference]) => reference.length));
        this.log(chalk.bold('Getting started:'));
        for (const [reference, description] of entries) {
          this.log(`  ${reference.padEnd(width)}  ${description}`);
        }
        this.log();
      }
      this.log(`Learn more: ${chalk.cyan('https://github.com/Fission-AI/OpenSpec')}`);
    }

    await this.syncCopilotCloudFiles(resolvedProjectPath, configuredAndNewTools);

    // 13. Detect new tool directories not currently configured
    this.detectNewTools(resolvedProjectPath, configuredAndNewTools);

    // 14. Display the profile notes
    this.displayProfileNotes(resolvedProjectPath, configuredAndNewTools, desiredWorkflows, profile);
    this.displaySetupNotes(configuredAndNewTools);

    // 15. List affected tools
    if (updatedTools.length > 0) {
      const toolDisplayNames = updatedTools;
      this.log(chalk.dim(`Tools: ${toolDisplayNames.join(', ')}`));
    }

    this.log();
    const affectedToolIds = [...new Set([...newlyConfiguredTools, ...updatedToolIds])];
    const restartHint = formatIdeRestart(affectedToolIds, delivery);
    if (restartHint) {
      this.log(chalk.dim(restartHint));
    }
    this.stopIfUpdateFailed(failedTools);
  }

  /**
   * Writes the shared copy in `.agents/skills/`, the links, and moves old
   * per-tool copies, once per run, when any tool that shares that folder is
   * being refreshed. If the shared copy itself can't be written, every tool
   * sharing it fails with that error, so nothing old of theirs is cleaned up
   * in this run.
   */
  private async installSharedSkillsForRun(
    projectPath: string,
    setUpToolIds: readonly string[],
    toolsToRefresh: readonly string[],
    workflowsFor: (toolId: string) => readonly string[]
  ): Promise<SharedSkillInstallResult> {
    const toolOptions = (ids: readonly string[]) =>
      ids
        .map((toolId) => AI_TOOLS.find((tool) => tool.value === toolId))
        .filter((tool): tool is NonNullable<typeof tool> => tool !== undefined);
    const empty: SharedSkillInstallResult = {
      writtenSkillCount: 0,
      removedSkillCount: 0,
      toolFailures: new Map(),
    };
    if (!toolOptions(toolsToRefresh).some(usesSharedSkills)) return empty;
    try {
      const result = await installSharedSkills({
        projectPath,
        tools: toolOptions(setUpToolIds),
        version: OPENSPEC_VERSION,
        workflowsFor,
        ops: this.ops,
        view: this.view,
        writesToDisk: !this.dryRun,
      });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Each tool sharing the folder fails with this; the plan lists those
      // failures, so there is no separate one to add.
      this.log(chalk.red(`✗ Could not write the shared skills in .agents/skills: ${message}`));
      const failure = new Error(`the shared skills in .agents/skills could not be written: ${message}`);
      return {
        ...empty,
        toolFailures: new Map(
          toolOptions(setUpToolIds).filter(usesSharedSkills).map((tool) => [tool.value, failure])
        ),
      };
    }
  }

  /**
   * Where a real update throws for failed tools, it also stops. A dry run
   * stops at the same point - so it plans nothing the real update would not
   * reach - but returns instead of throwing: the failures are already in the
   * plan, and the caller still gets every change planned before them.
   *
   * @returns whether the update stops here.
   */
  private stopIfUpdateFailed(failedTools: readonly ToolFailure[]): boolean {
    if (!this.dryRun) throwIfUpdateFailed(failedTools);
    return failedTools.length > 0;
  }

  /** The tree as the real update would see it at this point. */
  /**
   * Set when legacy files were found but their cleanup did not run (no
   * --force off a terminal, or the user said no). Nothing earlier releases
   * left is then removed in this run either: the user has not agreed to it.
   */
  private legacyCleanupSkipped = false;

  private get view(): FileView {
    return this.recorder?.view ?? DISK_VIEW;
  }

  /** The update's write seam, in the shape modules with their own writers take. */
  private fileOps(tool: string): LegacyCleanupOps & CopilotCloudFileOps {
    return {
      writeFile: (filePath, content) => this.ops.writeFile(filePath, content, tool),
      removeFile: (filePath) => this.ops.removeFile(filePath, tool),
      removeEmptyDirectory: (dirPath) => this.ops.removeEmptyDirectory(dirPath),
    };
  }

  /**
   * Plans the moves out of former tool roots that a non-interactive update
   * makes, against the tree as planned so far.
   */
  private async planLegacyToolMoves(
    projectPath: string,
    timing: 'before-generation' | 'after-generation',
    toolIds?: string[]
  ): Promise<void> {
    const recorder = this.recorder;
    if (!recorder) return;

    for (const op of planLegacyToolMigrations(projectPath, timing, toolIds, recorder.view)) {
      try {
        if (op.disposition === 'move') {
          await recorder.moveFile(op.source, op.destination, op.toolId);
        } else {
          await recorder.removeFile(op.source, op.toolId);
        }
      } catch {
        // The real migration leaves a file it cannot move where it is, and
        // says nothing; so does the plan.
        continue;
      }
      if (op.needsConsent) {
        recorder.addNote(
          'legacy-tool-directories',
          'Moves out of a renamed tool directory are listed as a non-interactive update makes them. At a terminal, update asks first, and declining leaves those files where they are.'
        );
      }
    }
  }

  private async syncCopilotCloudFiles(projectPath: string, configuredTools: string[]): Promise<void> {
    const ops = this.fileOps('github-copilot');
    try {
      if (includesGitHubCopilot(configuredTools)) {
        // Cloud files are opt-in (see cloud-agent.ts). `update` never prompts,
        // so it only refreshes files the user has already opted into (via
        // `openspec init` or a `githubCopilot.cloudAgent: true` config), or that
        // a pre-opt-in project already has. Opting in is a deliberate init/config
        // step, never a silent side effect of running update.
        if (await isCopilotCloudEnabled(projectPath)) {
          await writeCopilotCloudFiles(projectPath, ops);
          const collisions = await findUnmanagedCloudFiles(projectPath);
          if (collisions.length > 0) {
            this.log(
              chalk.dim(
                `Left your existing ${collisions.join(' and ')} untouched — add the OpenSpec ` +
                  `install step by hand so the Copilot cloud agent can run openspec.`
              )
            );
          }
          return;
        }

        // Explicit opt-out (githubCopilot.cloudAgent: false) means "not here":
        // remove any managed files a prior opt-in left behind (customized files
        // are preserved). If the user simply never decided, stay quiet unless
        // we're at an interactive terminal, where a one-line hint aids discovery.
        if (readCopilotCloudOptIn(projectPath) === false) {
          const removed = await removeCopilotCloudFiles(projectPath, ops);
          if (removed > 0) {
            this.log(
              chalk.dim(`Removed: ${removed} Copilot cloud agent file(s) (opted out of cloud files)`)
            );
          }
        } else if (isInteractive()) {
          this.log(
            chalk.dim(
              "GitHub Copilot cloud coding-agent files are available (opt-in). Enable with 'openspec init --copilot-cloud'."
            )
          );
        }
        return;
      }

      const removed = await removeCopilotCloudFiles(projectPath, ops);
      if (removed > 0) {
        this.log(chalk.dim(`Removed: ${removed} Copilot cloud agent file(s) (github-copilot not configured)`));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`Warning: failed to sync Copilot cloud agent files: ${message}`);
    }
  }

  /**
   * Tools whose skill files (SKILL.md and any references) no longer match
   * what this CLI generates.
   *
   * Skill freshness was decided solely by the `generatedBy:` line, so a body
   * edited after generation — a "helpful" PR touching `.claude/skills/**`, a
   * dotfile sync, another agent — left `update` reporting the install healthy.
   * A missing SKILL.md is left to the profile-sync check, which already knows
   * what a partial install means. A missing reference is drift: the skill is
   * there but points at a file that isn't.
   */
  private findToolsWithDriftedSkills(
    projectPath: string,
    toolIds: string[],
    workflowsForTool: (toolId: string) => readonly (typeof SKILL_WORKFLOWS)[number][]
  ): string[] {
    return toolIds.filter((toolId) => {
      const tool = AI_TOOLS.find((t) => t.value === toolId);
      if (!tool || !toolSupportsSkills(tool)) return false;
      if (!getToolSkillStatus(projectPath, tool.value, this.view).configured) return false;
      // The shared copy is a tool's own only once it is listed; until then its
      // skills are in its own folder and the update moves them (config sync).
      if (usesSharedSkills(tool) && !isToolListed(projectPath, tool.value, this.view)) return false;

      const dirs = [resolveToolSkillsDir(projectPath, tool)];
      const own = resolveSkillLinkDir(projectPath, tool);
      if (own) dirs.push(own);
      const skills = expectedSkillFiles(OPENSPEC_VERSION, workflowsForTool(toolId));
      return dirs.some(dir => [...skills].some(([name, files]) => {
        if (!this.view.exists(path.join(dir, name, 'SKILL.md'))) return false;
        return [...files].some(([file, generated]) => {
          try {
            const expected = dir === own && file === 'SKILL.md' ? projectSkillText(toolId, generated) : generated;
            return normalizeGeneratedFile(this.view.read(path.join(dir, name, file))) !== expected;
          } catch {
            return true;
          }
        });
      }));
    });
  }

  /**
   * Cleans up what earlier releases left behind that the current one never
   * writes: old copies under a tool's former root, and files at paths no tool
   * reads any more. Only untouched release output is removed; anything that
   * differs is kept and, for former roots, reported when `reportKept`.
   */
  private async removeEarlierReleaseLeftovers(
    projectPath: string,
    updatedToolIds: readonly string[],
    anyToolFailed: boolean,
    reportKept = true
  ): Promise<void> {
    // A tool that shares its current root with another (Codex and
    // Antigravity both use `.agents`) is skipped above when the other one owns
    // that root, which left its old copies under its former root forever.
    // After-generation migrations only act where the shared root already holds
    // the current file, so here they can only drop a redundant old copy or
    // report one that differs — never move anything into another tool's root.
    const sharedRootStragglers = Object.entries(LEGACY_TOOL_ROOTS)
      .filter(([toolId, roots]) =>
        !updatedToolIds.includes(toolId) &&
        roots.some((root) => root.timing === 'after-generation')
      )
      .map(([toolId]) => toolId);
    // Like the sweep below, nothing old goes after a tool failed. A declined
    // cleanup does not stop it: it only drops copies the shared folder
    // already holds, as each updated tool's own move does.
    if (sharedRootStragglers.length > 0 && !anyToolFailed) {
      if (!this.dryRun) {
        for (const migration of migrateLegacyToolDirs(
          projectPath,
          sharedRootStragglers,
          'after-generation'
        )) {
          if (hasMovableContent(migration)) {
            this.log(chalk.dim(`Removed old ${describeLegacyMigration(migration)} from ${migration.from}`));
          }
          if (reportKept) this.reportKeptInPlace(migration);
        }
      } else {
        await this.planLegacyToolMoves(projectPath, 'after-generation', sharedRootStragglers);
      }
    }

    // Files an earlier release wrote where no tool reads them any more, still
    // exactly as that release wrote them, hold nothing of the user's. Not
    // after a declined cleanup, and not after a tool failed to update: its
    // current files may be incomplete, so its old ones may still be needed.
    const staleReleasedFiles = this.legacyCleanupSkipped || anyToolFailed
      ? []
      : await findStaleReleasedFiles(projectPath, this.view);
    const removed: string[] = [];
    for (const rel of staleReleasedFiles) {
      // findStaleReleasedFiles proved each path reaches its literal file with
      // no link on the way, so this is that file.
      try {
        await this.ops.removeFile(path.join(projectPath, ...rel.split('/')), 'earlier-release');
        removed.push(rel);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.log(chalk.yellow(`Could not remove ${rel}: ${message}`));
      }
    }
    if (removed.length > 0) {
      if (!this.dryRun) {
        await pruneEmptyParents(projectPath, removed);
      }
      this.log(
        chalk.dim(
          `Removed ${removed.length} unchanged file${removed.length === 1 ? '' : 's'} ` +
            'an earlier OpenSpec release left where no tool reads them now.'
        )
      );
    }
  }

  /**
   * Display message when all tools are up to date.
   */
  private displayUpToDateMessage(toolStatuses: ToolVersionStatus[]): void {
    const toolNames = toolStatuses.map((s) => s.toolId);
    this.log(chalk.green(`✓ All ${toolStatuses.length} tool(s) up to date (v${OPENSPEC_VERSION})`));
    this.log(chalk.dim(`  Tools: ${toolNames.join(', ')}`));
    this.log();
    this.log(chalk.dim('Use --force to refresh files anyway.'));
  }

  /**
   * Display the update plan showing which tools need updating.
   */
  private displayUpdatePlan(
    toolsToUpdate: string[],
    statusByTool: Map<string, ToolVersionStatus>,
    upToDate: ToolVersionStatus[],
    driftedSkills: ReadonlySet<string> = new Set()
  ): void {
    const updates = toolsToUpdate.map((toolId) => {
      const status = statusByTool.get(toolId);
      // A skill with no version to read, whose text differs, is reported as that.
      if (status?.needsUpdate && !(status.generatedByVersion === null && driftedSkills.has(toolId))) {
        const fromVersion = status.generatedByVersion ?? 'unknown';
        return `${status.toolId} (${fromVersion} → ${OPENSPEC_VERSION})`;
      }
      // Say why: a user who edited a SKILL.md on purpose is owed the reason
      // their edit is about to be overwritten.
      if (driftedSkills.has(toolId)) {
        return `${toolId} (skill files differ from the generated content)`;
      }
      return `${toolId} (config sync)`;
    });

    this.log(`Updating ${toolsToUpdate.length} tool(s): ${updates.join(', ')}`);

    if (upToDate.length > 0) {
      const upToDateNames = upToDate.map((s) => s.toolId);
      this.log(chalk.dim(`Already up to date: ${upToDateNames.join(', ')}`));
    }
  }

  /**
   * Shows manual setup notes for configured tools that need extra
   * configuration before they pick up generated files.
   */
  private displaySetupNotes(toolIds: string[]): void {
    for (const toolId of toolIds) {
      const tool = AI_TOOLS.find((t) => t.value === toolId);
      if (tool?.setupNote) {
        this.log(chalk.yellow(`Setup required for ${tool.name}: ${tool.setupNote}`));
      }
    }
  }

  /**
   * Detects new tool directories that aren't currently configured and displays a hint.
   */
  private detectNewTools(projectPath: string, configuredTools: string[]): void {
    // A project that uses the global skills has no tools of its own to add.
    if (this.hasGlobalSkills && configuredTools.length === 0) return;
    const availableTools = getAvailableTools(projectPath);
    const configuredSet = new Set(configuredTools);

    const newTools = availableTools.filter((t) => !configuredSet.has(t.value));

    if (newTools.length > 0) {
      const newToolNames = newTools.map((tool) => tool.name);
      const isSingleTool = newToolNames.length === 1;
      const toolNoun = isSingleTool ? 'tool' : 'tools';
      const pronoun = isSingleTool ? 'it' : 'them';
      this.log();
      this.log(
        chalk.yellow(
          `Detected new ${toolNoun}: ${newToolNames.join(', ')}. Run 'openspec init' to add ${pronoun}.`
        )
      );
    }
  }

  /**
   * Prints the profile notes, in order, with one pointer at
   * `openspec config profile` rather than three.
   *
   * Every note is evaluated: reading them as one short-circuited `||` chain
   * would swallow whichever ran second.
   */
  private displayProfileNotes(
    projectPath: string,
    configuredTools: string[],
    desiredWorkflows: readonly string[] | undefined,
    profile: Profile
  ): void {
    const printedExtraNote = this.displayExtraWorkflowsNote(
      projectPath,
      configuredTools,
      desiredWorkflows ?? []
    );
    const printedMissingCoreNote = this.displayMissingCoreWorkflowsNote(profile, desiredWorkflows);
    this.displayOptionalWorkflowsNote(
      configuredTools,
      desiredWorkflows,
      printedExtraNote || printedMissingCoreNote
    );
  }

  /**
   * Displays a note about extra workflows installed that aren't in the current profile.
   */
  private displayExtraWorkflowsNote(
    projectPath: string,
    configuredTools: string[],
    profileWorkflows: readonly string[]
  ): boolean {
    const installedWorkflows = scanInstalledWorkflows(projectPath, configuredTools);
    const profileSet = new Set(profileWorkflows);
    const extraWorkflows = installedWorkflows.filter((w) => !profileSet.has(w));

    if (extraWorkflows.length > 0) {
      this.log(chalk.dim(`Note: ${extraWorkflows.length} extra ${extraWorkflows.length === 1 ? 'workflow' : 'workflows'} not in profile (use \`openspec config profile\` to manage)`));
      return true;
    }
    return false;
  }

  /**
   * Point out core workflows a custom profile is missing, so releases that
   * grow CORE_WORKFLOWS stay discoverable. Keep custom profiles user-owned;
   * do not mutate them.
   */
  private displayMissingCoreWorkflowsNote(profile: Profile, workflows?: readonly string[]): boolean {
    if (profile !== 'custom' || !workflows) {
      return false;
    }

    const workflowSet = new Set(workflows);
    const missing = CORE_WORKFLOWS.filter((workflow) => !workflowSet.has(workflow));

    if (missing.length === 0) {
      return false;
    }

    const label = missing.length === 1 ? 'workflow' : 'workflows';
    const pronoun = missing.length === 1 ? 'it' : 'them';
    this.log(chalk.dim(`Note: Your custom profile is missing ${missing.length} core ${label}: ${missing.join(', ')}`));
    this.log(chalk.dim(`Run \`openspec config profile\` to add ${pronoun}, or \`openspec config profile core\` to use the core set.`));
    return true;
  }

  /**
   * Fallback pointer to the workflows the profile leaves out.
   *
   * `update` already points at `openspec config profile` when files drift from
   * the profile, and when a custom profile is missing core workflows. Neither
   * fires for the default `core` profile, so the user `update` is most likely
   * to be helping — the one who ran it because a command they read about never
   * appeared — learns nothing (#1076). This covers that gap.
   *
   * Silent when another note already pointed at the same command, and when no
   * tool is configured: adding workflows would write nothing there.
   */
  private displayOptionalWorkflowsNote(
    configuredTools: string[],
    workflows: readonly string[] | undefined,
    alreadyPointedAtProfileConfig: boolean
  ): void {
    if (alreadyPointedAtProfileConfig || !workflows) {
      return;
    }

    if (configuredTools.length === 0) {
      return;
    }

    const note = formatOptionalWorkflowsNote(workflows);
    if (!note) {
      return;
    }
    for (const line of note) {
      this.log(chalk.dim(line));
    }
  }

  private reportKeptInPlace(migration: LegacyToolMigration): void {
    const notice = keptInPlaceNotice(migration);
    if (notice) this.log(chalk.dim(notice));
  }

  private async offerConsentedLegacyMigrations(
    projectPath: string
  ): Promise<LegacyToolMigration[]> {
    const pending = findLegacyToolMigrations(projectPath).filter((m) => m.needsConsent);
    const declined: LegacyToolMigration[] = [];
    if (pending.length === 0) return declined;

    for (const migration of pending) {
      // Nothing movable: every legacy file differs from its counterpart, so
      // there is no move to offer. Still say so — silence would leave two
      // divergent copies the user never hears about.
      if (!hasMovableContent(migration)) {
        this.reportKeptInPlace(migration);
        this.log();
        continue;
      }

      this.log(chalk.yellow(legacyMigrationNotice(migration)));

      if (this.shouldPrompt()) {
        const { confirm } = await import('@inquirer/prompts');
        let shouldMigrate: boolean;
        try {
          shouldMigrate = await confirm({
            message: `Move ${describeLegacyMigration(migration)} from ${migration.from}/ to ${migration.to}/?`,
            default: true,
          });
        } catch {
          // Closed stdin is not consent, and it must not abort the update.
          shouldMigrate = false;
        }
        if (!shouldMigrate) {
          // Say what declining costs. OpenSpec writes the current root now, so
          // the files keep working where they are, but OpenSpec stops managing
          // them — it no longer looks in the former directory.
          this.log(
            chalk.dim(
              `Left in place. OpenSpec writes ${migration.to}/ now and will not manage ` +
                `${migration.from}/, so those files stay as they are until you move them. ` +
                `You will be asked again next run.`
            )
          );
          this.log();
          declined.push(migration);
          continue;
        }
      }

      // A dry run has already planned these moves (planLegacyToolMoves).
      if (this.dryRun) continue;

      for (const applied of migrateLegacyToolDirs(projectPath, [migration.toolId])) {
        if (hasMovableContent(applied)) {
          this.log(chalk.dim(`Migrated ${describeLegacyMigration(applied)}: ${applied.from} → ${applied.to}`));
        }
        this.reportKeptInPlace(applied);
      }
      this.log();
    }

    return declined;
  }

  /**
   * Detect and handle legacy OpenSpec artifacts.
   * Unlike init, update warns but continues if legacy files found in non-interactive mode.
   * Returns array of tool IDs that were newly configured during legacy upgrade.
   */
  private async handleLegacyCleanup(
    projectPath: string,
    desiredWorkflows: readonly (typeof SKILL_WORKFLOWS)[number][],
    delivery: Delivery
  ): Promise<LegacyUpgradeResult> {
    // Detect legacy artifacts
    const detection = await detectLegacyArtifacts(projectPath);

    // Edited prompts are never part of the cleanup, so they are reported on
    // their own: on every --force run, even when nothing is left to remove.
    if (this.force) await this.reportEditedGlobalPrompts();

    if (!detection.hasLegacyArtifacts) {
      return { newlyConfiguredTools: [], workflowOverrides: {} }; // No legacy artifacts found
    }

    // Show what was detected
    const immediateSummary = formatDetectionSummary(omitGlobalLegacyPromptFiles(detection));
    const deferredSummary = formatDeferredGlobalPromptSummary(detection);
    if (immediateSummary || deferredSummary) {
      this.log();
      if (immediateSummary) {
        this.log(immediateSummary);
        this.log();
      }
      if (deferredSummary) {
        this.log(deferredSummary);
        this.log();
      }
    }

    // Files every earlier release generated in this project and nobody has
    // touched hold nothing to lose, so removing them needs neither --force nor
    // a prompt. Prompts in the home folder are shared by every project on the
    // machine: they neither set up a tool here nor get removed without --force
    // or a yes, so an interactive update still prompts for them.
    const projectDetection = omitGlobalLegacyPromptFiles(detection);
    const hasProjectRemovals = hasRepoLocalLegacyRemovals(detection);
    const hasGlobalPrompts = detection.globalSlashCommandFiles.length > 0;
    const projectFilesUnedited =
      !this.force &&
      hasProjectRemovals &&
      (await legacyCleanupDeletesOnlyReleasedOutput(projectPath, detection));
    const promptForCleanup = (hasGlobalPrompts || !projectFilesUnedited) && this.shouldPrompt();
    const removeWithoutPrompt = projectFilesUnedited && !promptForCleanup;
    if (removeWithoutPrompt) {
      this.log(
        chalk.dim('These are unchanged files from an earlier OpenSpec release, so update removes them.')
      );
      this.log();
    }

    if (this.force || removeWithoutPrompt) {
      // An unasked cleanup replaces every detected tool's old files, so it
      // sets up every one of them rather than offering a picker to untick.
      const legacyUpgrade = await this.upgradeLegacyTools(
        projectPath,
        removeWithoutPrompt ? projectDetection : detection,
        false,
        desiredWorkflows,
        delivery
      );
      // Unasked cleanup is all or nothing: if a tool failed to set up, its old
      // commands may still need openspec/AGENTS.md, so nothing old is removed.
      if (removeWithoutPrompt && (legacyUpgrade.failedTools ?? []).length > 0) {
        this.legacyCleanupSkipped = true;
        this.log(chalk.yellow('⚠ Kept the earlier release files because a tool failed to set up. Fix it and run update again.'));
        return legacyUpgrade;
      }
      await this.performImmediateLegacyCleanup(projectPath, detection, legacyUpgrade);
      if (removeWithoutPrompt && hasGlobalPrompts) {
        this.log(
          chalk.dim(
            `Left ${detection.globalSlashCommandFiles.length} OpenSpec prompt file(s) in your home folder: ` +
              'other projects may still use them. Run "openspec update --force" to remove them.'
          )
        );
        return legacyUpgrade;
      }
      return {
        ...legacyUpgrade,
        deferredGlobalCleanup: pickGlobalLegacyPromptFiles(
          detection,
          detection.globalSlashCommandFiles
        ),
      };
    }

    if (!promptForCleanup) {
      // Non-interactive mode without --force: warn and continue
      // (Unlike init, update doesn't abort - user may just want to update skills)
      this.legacyCleanupSkipped = hasProjectRemovals;
      this.log(chalk.yellow('⚠ Run with --force to auto-cleanup legacy files, or run interactively.'));
      this.log();
      this.recorder?.addNote(
        'legacy-artifacts',
        'Legacy OpenSpec artifacts were found. Update cleans them up only with --force or when you confirm at a terminal, so this plan leaves them alone; --dry-run --force lists that cleanup.'
      );
      return { newlyConfiguredTools: [], workflowOverrides: {} };
    }

    // Interactive mode: prompt for confirmation
    const { confirm } = await import('@inquirer/prompts');
    const shouldCleanup = await confirm({
      message: 'Upgrade and clean up legacy files?',
      default: true,
    });

    if (shouldCleanup) {
      const legacyUpgrade = await this.upgradeLegacyTools(
        projectPath,
        detection,
        true,
        desiredWorkflows,
        delivery
      );
      await this.performImmediateLegacyCleanup(projectPath, detection, legacyUpgrade);
      return {
        ...legacyUpgrade,
        deferredGlobalCleanup: pickGlobalLegacyPromptFiles(
          detection,
          detection.globalSlashCommandFiles
        ),
      };
    } else {
      this.legacyCleanupSkipped = hasProjectRemovals;
      this.log(chalk.dim('Skipping legacy cleanup. Continuing with skill update...'));
      this.log();
      return { newlyConfiguredTools: [], workflowOverrides: {} };
    }
  }

  /**
   * Cleans approved repo-local legacy artifacts before configured tools refresh.
   */
  private async performImmediateLegacyCleanup(
    projectPath: string,
    detection: LegacyDetectionResult,
    legacyUpgrade: LegacyUpgradeResult
  ): Promise<void> {
    // Tools whose upgrade was skipped (shared root owned by another) or failed
    // had no replacement written, so their repo-local legacy files must be
    // preserved.
    const toolsWithoutReplacement = [
      ...(legacyUpgrade.skippedSharedSkillTools ?? []),
      ...(legacyUpgrade.failedTools ?? []).flatMap((failure) => failure.toolId ?? []),
    ];
    const immediateDetection = omitToolLegacyArtifacts(
      omitGlobalLegacyPromptFiles(detection),
      toolsWithoutReplacement
    );
    if (immediateDetection.hasLegacyArtifacts) {
      await this.performLegacyCleanup(projectPath, immediateDetection);
    }
  }

  /**
   * Cleans approved global Codex prompts after configured tools refresh so newly
   * installed replacement skills can retire their prompts in the same run.
   */
  private async performDeferredGlobalPromptCleanup(
    projectPath: string,
    detection: LegacyDetectionResult
  ): Promise<void> {
    // Read the tree as planned: a dry run has not written the replacement
    // skills this check looks for.
    const availableCodexWorkflows = new Set(
      scanInstalledWorkflows(projectPath, ['codex'], this.view)
    );
    const removableMatches = getLegacyGlobalPromptMatches(detection)
      .filter((prompt) => prompt.workflowIds.every((workflowId) => availableCodexWorkflows.has(workflowId)));

    if (removableMatches.length > 0) {
      await this.performLegacyCleanup(
        projectPath,
        pickGlobalLegacyPromptFiles(
          detection,
          removableMatches.map((prompt) => prompt.path)
        )
      );
    }

    const blockedMatches = getLegacyGlobalPromptMatches(detection)
      .filter((prompt) => !removableMatches.some((match) => match.path === prompt.path));

    if (removableMatches.length > 0) await this.reportEditedGlobalPrompts();

    if (blockedMatches.length > 0) {
      this.log(chalk.yellow('Preserved deferred global prompts without replacement skills:'));
      for (const prompt of blockedMatches) {
        this.log(chalk.dim(`  - ${prompt.toolId}: ${prompt.path}`));
      }
      this.log();
    }
  }

  /**
   * Lists home-folder prompts with OpenSpec's file names that the user
   * edited: kept by every cleanup, so said once per run.
   */
  private async reportEditedGlobalPrompts(): Promise<void> {
    if (this.editedGlobalPromptsReported) return;
    this.editedGlobalPromptsReported = true;
    const edited = await findEditedLegacyGlobalPrompts();
    if (edited.length === 0) return;
    this.log(
      chalk.yellow(
        `Kept ${edited.length} prompt ${edited.length === 1 ? 'file' : 'files'} in your home folder that ` +
          `${edited.length === 1 ? 'differs' : 'differ'} from what OpenSpec generated (likely edited):`
      )
    );
    for (const file of edited) this.log(chalk.dim(`  ${file}`));
    this.log(chalk.dim('Move anything worth keeping into the skill, then delete by hand.'));
    this.log();
  }

  /**
   * Perform cleanup of legacy artifacts.
   */
  private async performLegacyCleanup(projectPath: string, detection: LegacyDetectionResult): Promise<void> {
    const spinner = this.startSpinner('Cleaning up legacy files...');

    const result = await cleanupLegacyArtifacts(projectPath, detection, this.fileOps('openspec'));

    spinner.succeed('Legacy files cleaned up');

    const summary = formatCleanupSummary(result);
    if (summary) {
      this.log();
      this.log(summary);
    }

    this.log();
  }

  /**
   * Upgrades unconfigured legacy tools into the skills-based setup and carries
   * workflow overrides for migrations that should mirror legacy Codex prompts.
   */
  private async upgradeLegacyTools(
    projectPath: string,
    detection: LegacyDetectionResult,
    canPrompt: boolean,
    desiredWorkflows: readonly (typeof SKILL_WORKFLOWS)[number][],
    delivery: Delivery
  ): Promise<LegacyUpgradeResult> {
    // Get tools that had legacy artifacts
    const legacyTools = getToolsFromLegacyArtifacts(detection);

    if (legacyTools.length === 0) {
      return { newlyConfiguredTools: [], workflowOverrides: {} };
    }

    // Get currently configured tools
    const configuredTools = getConfiguredToolsForProfileSync(projectPath, this.view);
    const configuredSet = new Set(configuredTools);

    // Filter to tools that aren't already configured
    const unconfiguredLegacyTools = legacyTools.filter((t) => !configuredSet.has(t));

    if (unconfiguredLegacyTools.length === 0) {
      return { newlyConfiguredTools: [], workflowOverrides: {} };
    }

    // Get valid tools (those with skillsDir)
    const validToolIds = new Set(getToolsWithSkillsDir());
    const validUnconfiguredTools = unconfiguredLegacyTools.filter((t) => validToolIds.has(t));

    if (validUnconfiguredTools.length === 0) {
      return { newlyConfiguredTools: [], workflowOverrides: {} };
    }

    // Show what tools were detected from legacy artifacts
    this.log(chalk.bold('Tools detected from legacy artifacts:'));
    for (const toolId of validUnconfiguredTools) {
      const tool = AI_TOOLS.find((t) => t.value === toolId);
      this.log(`  • ${tool?.name || toolId}`);
    }
    this.log();

    let selectedTools: string[];

    if (this.force || !canPrompt) {
      // Non-interactive with --force: auto-select detected tools
      selectedTools = validUnconfiguredTools;
      this.log(`Setting up skills for: ${selectedTools.join(', ')}`);
    } else {
      // Interactive mode: prompt for tool selection with detected tools pre-selected
      const { searchableMultiSelect } = await import('../prompts/searchable-multi-select.js');

      const sortedChoices = validUnconfiguredTools.map((toolId) => {
        const tool = AI_TOOLS.find((t) => t.value === toolId);
        return {
          name: tool?.name || toolId,
          value: toolId,
          searchAliases: tool?.searchAliases,
          configured: false,
          preSelected: true, // Pre-select all detected legacy tools
        };
      });

      selectedTools = await searchableMultiSelect({
        message: 'Select tools to set up with the new skill system:',
        pageSize: 15,
        choices: sortedChoices,
        validate: (_selected: string[]) => true, // Allow empty selection (user can skip)
      });

      if (selectedTools.length === 0) {
        this.log(chalk.dim('Skipping tool setup.'));
        this.log();
        return { newlyConfiguredTools: [], workflowOverrides: {} };
      }
    }

    const inferredCodexWorkflows = withRouter(getProfileWorkflows(
      'custom',
      getLegacyWorkflowIdsForTool(detection, 'codex')
    )).filter((workflow): workflow is (typeof SKILL_WORKFLOWS)[number] =>
      (SKILL_WORKFLOWS as readonly string[]).includes(workflow)
    );

    // Create skills/commands for selected tools using effective profile+delivery.
    const newlyConfigured: string[] = [];
    const skippedSharedSkillTools: string[] = [];
    const failedTools: ToolFailure[] = [];
    const workflowOverrides: LegacyUpgradeResult['workflowOverrides'] = {};
    const workflowsForLegacyTool = (toolId: string) =>
      toolId === 'codex' && inferredCodexWorkflows.length > 0 ? inferredCodexWorkflows : desiredWorkflows;
    // The shared copy for every tool set up so far and every tool being added,
    // before any tool's former-root move (which needs it in place).
    const sharedInstall = await this.installSharedSkillsForRun(
      projectPath,
      [...new Set([...configuredTools, ...selectedTools])],
      selectedTools,
      workflowsForLegacyTool
    );

    for (const toolId of selectedTools) {
      const tool = AI_TOOLS.find((t) => t.value === toolId);
      if (!tool || !toolSupportsSkills(tool)) continue;

      const spinner = this.startSpinner(`Setting up ${tool.name}...`);

      try {
        const ownFolderError = sharedInstall.toolFailures.get(tool.value);
        if (ownFolderError) throw ownFolderError;
        if (tool.value === 'codex' && inferredCodexWorkflows.length > 0) {
          workflowOverrides[tool.value] = inferredCodexWorkflows;
        }


        spinner.succeed(`Setup complete for ${tool.name}`);
        newlyConfigured.push(toolId);
        if (this.dryRun) {
          await this.planLegacyToolMoves(projectPath, 'after-generation', [tool.value]);
        } else {
          for (const migration of migrateLegacyToolDirs(
            projectPath,
            [tool.value],
            'after-generation'
          )) {
            if (hasMovableContent(migration)) {
              this.log(chalk.dim(`Migrated ${describeLegacyMigration(migration)}: ${migration.from} → ${migration.to}`));
            }
            this.reportKeptInPlace(migration);
          }
        }
      } catch (error) {
        spinner.fail(`Failed to set up ${tool.name}`);
        const message = error instanceof Error ? error.message : String(error);
        this.log(chalk.red(`  ${message}`));
        failedTools.push({ name: tool.name, error: message, toolId: tool.value });
        this.recorder?.addFailure(tool.value, message);
      }
    }

    if (newlyConfigured.length > 0) {
      this.log();
    }

    return {
      newlyConfiguredTools: newlyConfigured,
      workflowOverrides,
      skippedSharedSkillTools,
      failedTools,
    };
  }
}
