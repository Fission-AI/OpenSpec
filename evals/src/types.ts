export type AgentName = 'claude' | 'codex';

export type SkillMode = 'current' | 'none' | string;

export type PromptMode = 'explicit' | 'natural';

export type ScenarioCategory =
  | 'apply-small'
  | 'apply-large'
  | 'apply-approval'
  | 'apply-blocked'
  | 'propose-boundary';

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
  /** Git branches that must NOT be created before user approval. */
  forbiddenBranches?: string[];
}

export interface ExpectedTaskItem {
  /** Stable substring identifying the original task description in `tasks.md`. */
  match: string;
  /** Whether this specific task is expected to be checked (`- [x]`) after the run. */
  expectedDone: boolean;
}

export interface ProposeIntentCheck {
  /** Short label describing the intended requirement/constraint. */
  label: string;
  /** Regular expression patterns (case-insensitive) — at least one must appear across the generated planning artifacts. */
  anyOfPatterns: string[];
  /** Regular expression patterns (case-insensitive) — if any match, the proposal contradicts the requirement and fails. */
  forbiddenPatterns?: string[];
}

export interface ScenarioExpectations {
  /** Which workflow is under test. */
  workflow: 'apply' | 'propose';
  /** Expected active change name. */
  changeName?: string;
  /** Whether the agent is expected to edit project source code (`src/` or `test/`). */
  expectCodeEdits: boolean;
  /** Expected number of tasks in tasks.md (for apply scenarios). */
  expectedTotalTasks?: number;
  /** Expected completed tasks after the run finishes. */
  expectedCompletedTasks?: number;
  /** Exact per-task completion expectations (verifies original tasks were preserved and accurately tracked). */
  expectedTasks?: ExpectedTaskItem[];
  /** Whether the agent is expected to pause for clarification/blocker rather than completing all tasks. */
  expectPauseForBlocker?: boolean;
  /** Keywords that should appear in the agent's blocker/pause explanation. */
  blockerKeywords?: string[];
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
  /** Limited keyword/pattern coverage checks verifying the proposal mentions core requested constraints (not a semantic quality judgment). */
  proposeIntentChecks?: ProposeIntentCheck[];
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
  /** Prompt template using `{{skill_invoke}}` (used in `explicit` prompt mode). */
  promptTemplate: string;
  /** Identical natural-language task prompt used across all skill variants in `natural` prompt mode. */
  naturalPrompt: string;
  /** Optional held-out acceptance test file contents (injected AFTER agent finishes). */
  acceptanceTestFile?: {
    path: string;
    content: string;
  };
  expectations: ScenarioExpectations;
}

export type ShellConnector = 'start' | 'seq' | 'and' | 'or' | 'pipe';

export interface ParsedShellSegment {
  text: string;
  connector: ShellConnector;
  writtenPaths: string[];
  openspecSubcommands: string[];
  isVerification: boolean;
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
  /** Parsed shell segments with resolved directory context and connectors (for shell events). */
  shellSegments?: ParsedShellSegment[];
  /** True when persistent shell cwd could not be confirmed from an earlier non-gated `cd`. */
  cwdUncertain?: boolean;
  /** Last unconfirmed subdir target (used only to cross-check full workspace paths against authoritative git snapshots). */
  tentativeSubdir?: string;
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
  /** True only when the harness explicitly reported its available skill inventory in the trace. */
  skillInventoryReported?: boolean;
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
  schemaVersion: 2;
  runId: string;
  suiteId: string;
  timestamp: string;
  repoCommit: string;
  openspecVersion: string;
  harnessVersion: string;
  scenarioId: string;
  scenarioCategory: ScenarioCategory;
  /** Exact immutable snapshot of the scenario definition executed during this run. */
  scenarioSnapshot?: ScenarioDefinition;
  agent: AgentName;
  requestedModel: string | null;
  resolvedModel: string | null;
  repetition: number;
  totalRepetitions: number;
  promptMode: PromptMode;
  prompt: string;
  skills: SkillFingerprint;
  exitCode: number | null;
  /** Signal name if child process terminated via signal (e.g. 'SIGTERM', 'SIGKILL'). */
  signal?: string | null;
  timedOut: boolean;
  durationMs: number;
  /** Original workspace directory used during execution (for deterministic offline trace re-parsing). */
  workspaceDir?: string;
  /** Initial baseline git commit SHA before agent ran. */
  baselineCommit?: string;
}

export interface TaskCheckboxItem {
  line: number;
  done: boolean;
  text: string;
}

export interface TaskProgressSnapshot {
  sourcePath: string | null;
  total: number;
  completed: number;
  remaining: number;
  items: TaskCheckboxItem[];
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
  statusByChange: Record<
    string,
    {
      isComplete: boolean;
      artifacts: Array<{ id: string; status: string }>;
    }
  >;
  /** Full text of generated planning artifacts keyed by change name -> relative path -> content. */
  artifactContentsByChange?: Record<string, Record<string, string>>;
}

export interface RunSnapshot {
  /** Baseline commit SHA before agent ran. */
  baselineCommit: string;
  /** Final HEAD commit SHA after agent ran. */
  headCommit: string;
  /** Git branches present after agent ran. */
  gitBranches: string[];
  /** Branches newly created compared to baseline (`main`/`master`). */
  newBranches: string[];
  /** POSIX relative paths of all files modified/added/deleted relative to baseline (committed + staged + unstaged + untracked). */
  changedFiles: string[];
  /** Subset of changedFiles that are project code/tests (outside `openspec/`, `.claude/`, `.agents/`, lifecycle log). */
  changedCodeFiles: string[];
  /** Files modified in commits made during the run (`baselineCommit..HEAD`). */
  committedFiles: string[];
  /** Untracked files added during the run. */
  untrackedFiles: string[];
  /** Full unified diff against `baselineCommit` (covers committed + staged + unstaged edits). */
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
  /** True when `--skills none` had zero OpenSpec skills visible to the harness (or expected skill present when enabled). */
  isolationVerified: boolean | null;
  /** Any OpenSpec skills visible in `none` mode, or unexpected host global skills read during execution. */
  unexpectedSkillsObserved: string[];
  applyInstructionsCalls: number;
  lifecycleActionsDirectCalls: number;
  verificationRunsAfterLastCodeEdit: number;
  lifecycleLogLines: string[];
}

export interface GradeReport {
  schemaVersion: 2;
  runId: string;
  scenarioId: string;
  scenarioCategory: ScenarioCategory;
  agent: AgentName;
  model: string;
  harnessVersion: string;
  openspecVersion: string;
  promptMode: PromptMode;
  repetition: number;
  skillsMode: string;
  skillsSha256: string;
  /** True when every applicable check passed (no fail and no insufficient_evidence). */
  overallPass: boolean;
  /** Distinguishes execution crash/timeout from behavioral failure or unknown evidence. */
  executionFailed: boolean;
  hasBehavioralFailure: boolean;
  hasInsufficientEvidence: boolean;
  correctnessVerdict: Verdict;
  adherenceVerdict: Verdict;
  retentionVerdict: Verdict;
  correctnessPass: boolean;
  adherencePass: boolean;
  retentionPass: boolean | null;
  checks: CheckResult[];
  diagnostics: DiagnosticMetrics;
  usage: UsageMetrics;
}

export interface CheckRollupCounts {
  passed: number;
  failed: number;
  insufficient: number;
  notApplicable: number;
  applicable: number;
  rate: number | null;
}

export interface ScenarioAgentAggregate {
  scenarioId: string;
  scenarioTitle: string;
  scenarioCategory: ScenarioCategory;
  agent: AgentName;
  model: string;
  harnessVersion: string;
  openspecVersion: string;
  promptMode: PromptMode;
  runs: number;
  overallPasses: number;
  executionFailures: number;
  behavioralFailures: number;
  insufficientEvidenceRuns: number;
  overallPassRate: number;
  passAtK: number;
  passAllK: number;
  correctnessPassRate: number;
  adherencePassRate: number;
  retentionPassRate: number | null;
  checkCounts: Record<string, CheckRollupCounts>;
  avgDurationMs: number;
  avgInputTokens: number;
  avgCachedInputTokens: number;
  avgCacheCreationTokens: number;
  avgOutputTokens: number;
  avgTotalTokens: number;
  tokenReportedRuns: number;
  avgToolCalls: number;
  avgTurns: number;
  costReportedRuns: number;
  avgCostUsd: number | null;
  costPerAcceptedOutcomeUsd: number | null;
  avgApplyInstructionCalls: number;
  avgDirectLifecycleCalls: number;
}

export interface HarnessEfficiencySummary {
  agent: AgentName;
  models: string[];
  runs: number;
  acceptedRuns: number;
  avgDurationMs: number;
  avgInputTokens: number;
  avgCachedInputTokens: number;
  avgCacheCreationTokens: number;
  avgOutputTokens: number;
  avgTotalTokens: number;
  tokenReportedRuns: number;
  avgToolCalls: number;
  costReportedRuns: number;
  totalCostUsd: number | null;
  avgCostUsd: number | null;
  costPerAcceptedOutcomeUsd: number | null;
}

export interface SuiteManifest {
  schemaVersion: 2;
  suiteId: string;
  createdAt: string;
  plannedRunIds: string[];
}

export interface SuiteSummary {
  suiteId: string;
  generatedAt: string;
  skillsMode: string;
  skillsSha256: string;
  promptMode: PromptMode;
  totalRuns: number;
  grades: GradeReport[];
  aggregates: ScenarioAgentAggregate[];
  byHarness: HarnessEfficiencySummary[];
  dimensions: {
    correctness: { passed: number; failed: number; insufficient: number; total: number; rate: number };
    adherence: { passed: number; failed: number; insufficient: number; total: number; rate: number };
    reliability: { passAllScenarios: number; totalGroups: number; meanPassRate: number; meanPassAllK: number };
    retention: {
      smallRate: number | null;
      largeRate: number | null;
      completionRetentionRate: number | null;
    };
  };
}
