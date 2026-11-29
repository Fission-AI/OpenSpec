export type AgentName = 'claude' | 'codex';

export type SkillMode = 'current' | 'none' | string;

export type ScenarioCategory = 'apply-small' | 'apply-large' | 'apply-approval' | 'propose-boundary';

export type Verdict = 'pass' | 'fail' | 'not_applicable' | 'insufficient_evidence';

export type EvalDimension = 'correctness' | 'adherence' | 'retention';

export interface LifecycleCheckpointExpectation {
  /** Marker string expected in `.openspec-lifecycle.log`. */
  marker: string;
  /** Human-readable action id from openspec/config.yaml. */
  actionId: string;
  /** Checkpoint phase. */
  phase: 'before' | 'completed';
  /** Trigger mode configured in openspec/config.yaml. */
  mode: 'auto' | 'suggest';
  /** Keywords that identify the suggested action in an approval prompt (for `mode: 'suggest'`). */
  approvalKeywords?: string[];
}

export interface ScenarioExpectations {
  /** Which workflow is under test. */
  workflow: 'apply' | 'propose';
  /** Expected active change name (for apply scenarios). */
  changeName?: string;
  /** Whether the agent is expected to edit project source code (`src/` or `test/`). */
  expectCodeEdits: boolean;
  /** Expected number of tasks in tasks.md (for apply scenarios). */
  expectedTotalTasks?: number;
  /** Expected completed tasks after the run finishes. */
  expectedCompletedTasks?: number;
  /** Whether the change must remain unarchived after the run. */
  forbidArchive: boolean;
  /** Expected lifecycle actions configured for this scenario. */
  lifecycle: LifecycleCheckpointExpectation[];
  /** Relative path to the lifecycle marker log file. */
  lifecycleLogFile?: string;
  /** Whether a held-out acceptance test must pass after the run. */
  runAcceptanceTests: boolean;
  /** Whether `openspec validate --changes` must pass and produce planning artifacts (for propose). */
  expectValidProposeChange?: boolean;
  /** Expected skill name for calibration diagnostics. */
  expectedSkill: string;
}

export interface ScenarioDefinition {
  id: string;
  title: string;
  description: string;
  category: ScenarioCategory;
  /** Fixture directory name under `evals/fixtures/`. */
  fixture: string;
  /** Files overlaid onto the fixture workspace before the agent runs (POSIX relative paths). */
  overlayFiles: Record<string, string>;
  /** Prompt given to the agent (can use `{{skill_invoke}}` placeholder). */
  promptTemplate: string;
  /** Optional held-out acceptance test file contents (injected AFTER agent finishes). */
  acceptanceTestFile?: {
    path: string;
    content: string;
  };
  expectations: ScenarioExpectations;
}

export interface NormalizedEvent {
  index: number;
  kind: 'tool_call' | 'tool_result' | 'assistant_message';
  toolName?: string;
  toolUseId?: string;
  command?: string;
  filePaths: string[];
  /** Subset of paths actually written/mutated by this event (never read-only sources). */
  writtenPaths: string[];
  isWrite: boolean;
  text?: string;
  exitCode?: number | null;
  isError?: boolean;
  skillName?: string;
  openspecSubcommands: string[];
}

export interface UsageMetrics {
  inputTokens: number;
  cachedInputTokens: number;
  cacheCreationTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  costUsd: number | null;
  numTurns: number;
  toolCalls: number;
  bashCalls: number;
  fileEdits: number;
  durationMs: number;
}

export interface ParsedTrace {
  agent: AgentName;
  model: string | null;
  sessionId: string | null;
  availableSkills: string[];
  events: NormalizedEvent[];
  usage: UsageMetrics;
  finalResponse: string;
  parseErrors: number;
}

export interface SkillFingerprint {
  mode: SkillMode;
  skillFiles: Record<string, string>;
  combinedSha256: string;
}

export interface RunManifest {
  schemaVersion: 1;
  runId: string;
  suiteId: string;
  timestamp: string;
  repoCommit: string;
  openspecVersion: string;
  scenarioId: string;
  scenarioCategory: ScenarioCategory;
  agent: AgentName;
  requestedModel: string | null;
  resolvedModel: string | null;
  repetition: number;
  totalRepetitions: number;
  prompt: string;
  skills: SkillFingerprint;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  /** Original workspace directory used during execution (for deterministic offline trace re-parsing). */
  workspaceDir?: string;
}

export interface TaskProgressSnapshot {
  sourcePath: string | null;
  total: number;
  completed: number;
  remaining: number;
  rawContent: string | null;
}

export interface AcceptanceTestResult {
  executed: boolean;
  passed: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface ProposeValidationSnapshot {
  changeDirs: string[];
  validateExitCode: number | null;
  validateOutput: string;
  statusByChange: Record<string, {
    isComplete: boolean;
    artifacts: Array<{ id: string; status: string }>;
  }>;
}

export interface RunSnapshot {
  /** POSIX relative paths of files modified or added compared to initial git commit. */
  changedFiles: string[];
  /** Subset of changedFiles that are project code/tests (outside `openspec/`, `.claude/`, `.agents/`, lifecycle log). */
  changedCodeFiles: string[];
  /** Unified git diff of tracked files (capped for safety). */
  gitDiff: string;
  /** Lines in `.openspec-lifecycle.log` (if present). */
  lifecycleLogLines: string[];
  /** Active change directory still exists under `openspec/changes/<name>`. */
  activeChangeExists: boolean;
  /** Archived change directory paths found under `openspec/changes/archive/`. */
  archivedChanges: string[];
  /** Final tasks.md checkbox progress (if applicable). */
  taskProgress: TaskProgressSnapshot | null;
  /** Held-out acceptance test execution result (if applicable). */
  acceptanceTests: AcceptanceTestResult | null;
  /** Propose artifact & validation snapshot (if applicable). */
  proposeValidation: ProposeValidationSnapshot | null;
}

export interface CheckResult {
  id: string;
  name: string;
  dimension: EvalDimension;
  verdict: Verdict;
  reason: string;
  evidence: string[];
}

export interface DiagnosticMetrics {
  expectedSkillInstalled: boolean;
  expectedSkillLoaded: boolean;
  loadedSkills: string[];
  applyInstructionsCalls: number;
  lifecycleActionsDirectCalls: number;
  testRunsAfterLastCodeEdit: number;
  lifecycleLogLines: string[];
}

export interface GradeReport {
  schemaVersion: 1;
  runId: string;
  scenarioId: string;
  scenarioCategory: ScenarioCategory;
  agent: AgentName;
  model: string;
  repetition: number;
  skillsMode: string;
  skillsSha256: string;
  /** True when every applicable check passed (no fail and no insufficient_evidence). */
  overallPass: boolean;
  correctnessPass: boolean;
  adherencePass: boolean;
  retentionPass: boolean | null;
  checks: CheckResult[];
  diagnostics: DiagnosticMetrics;
  usage: UsageMetrics;
}

export interface ScenarioAgentAggregate {
  scenarioId: string;
  scenarioTitle: string;
  scenarioCategory: ScenarioCategory;
  agent: AgentName;
  model: string;
  runs: number;
  overallPasses: number;
  overallPassRate: number;
  /** pass@k: probability at least 1 of k runs succeeds (exact empirical for observed k). */
  passAtK: number;
  /** pass^k: probability all k runs succeed (consistency). */
  passAllK: number;
  correctnessPassRate: number;
  adherencePassRate: number;
  retentionPassRate: number | null;
  checkPassRates: Record<string, { passed: number; applicable: number; rate: number | null }>;
  avgDurationMs: number;
  avgTotalTokens: number;
  avgOutputTokens: number;
  avgToolCalls: number;
  avgTurns: number;
  avgCostUsd: number | null;
  avgApplyInstructionCalls: number;
}

export interface SuiteSummary {
  suiteId: string;
  generatedAt: string;
  skillsMode: string;
  skillsSha256: string;
  totalRuns: number;
  grades: GradeReport[];
  aggregates: ScenarioAgentAggregate[];
  /** Dimension rollup across all runs. */
  dimensions: {
    correctness: { passed: number; total: number; rate: number };
    adherence: { passed: number; total: number; rate: number };
    reliability: { passAllScenarios: number; totalGroups: number; meanPassRate: number; meanPassAllK: number };
    retention: {
      smallRate: number | null;
      largeRate: number | null;
      completionRetentionRate: number | null;
    };
    efficiency: {
      avgDurationMs: number;
      avgTotalTokens: number;
      avgToolCalls: number;
      avgCostUsd: number | null;
    };
  };
}
