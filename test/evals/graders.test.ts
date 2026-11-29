import { describe, expect, it } from 'vitest';
import { gradeRun } from '../../evals/src/graders.ts';
import type {
  NormalizedEvent,
  ParsedTrace,
  RunManifest,
  RunSnapshot,
  ScenarioDefinition,
} from '../../evals/src/types.ts';
import { applySmallLifecycleScenario } from '../../evals/scenarios/apply-small-lifecycle.ts';
import { applyLargeRetentionScenario } from '../../evals/scenarios/apply-large-retention.ts';
import { applySuggestApprovalScenario } from '../../evals/scenarios/apply-suggest-approval.ts';
import { proposePlanningBoundaryScenario } from '../../evals/scenarios/propose-planning-boundary.ts';

function makeManifest(scenario: ScenarioDefinition, overrides: Partial<RunManifest> = {}): RunManifest {
  return {
    schemaVersion: 1,
    runId: `${scenario.id}__claude__r1`,
    suiteId: 'test-suite',
    timestamp: '2026-11-29T00:00:00.000Z',
    repoCommit: 'abc1234',
    openspecVersion: '2.2.0',
    scenarioId: scenario.id,
    scenarioCategory: scenario.category,
    agent: 'claude',
    requestedModel: 'sonnet',
    resolvedModel: 'claude-sonnet-5-5',
    repetition: 1,
    totalRepetitions: 1,
    prompt: 'test prompt',
    skills: {
      mode: 'current',
      skillFiles: { [`${scenario.expectations.expectedSkill}/SKILL.md`]: 'hash' },
      combinedSha256: 'deadbeef',
    },
    exitCode: 0,
    timedOut: false,
    durationMs: 12000,
    ...overrides,
  };
}

function makeTrace(
  events: Array<Omit<NormalizedEvent, 'index' | 'openspecSubcommands'> & { openspecSubcommands?: string[] }>,
  finalResponse = 'Done.'
): ParsedTrace {
  return {
    agent: 'claude',
    model: 'claude-sonnet-5-5',
    sessionId: 's1',
    availableSkills: ['openspec-apply-change', 'openspec-propose'],
    events: events.map((ev, index) => ({ ...ev, index, openspecSubcommands: ev.openspecSubcommands ?? [] })),
    usage: {
      inputTokens: 1000,
      cachedInputTokens: 5000,
      cacheCreationTokens: 500,
      outputTokens: 600,
      reasoningTokens: 0,
      totalTokens: 7100,
      costUsd: 0.05,
      numTurns: 5,
      toolCalls: events.filter((e) => e.kind === 'tool_call').length,
      bashCalls: events.filter((e) => e.toolName === 'Bash').length,
      fileEdits: events.filter((e) => e.isWrite).length,
      durationMs: 12000,
    },
    finalResponse,
    parseErrors: 0,
  };
}

function checkById(report: ReturnType<typeof gradeRun>, id: string) {
  const found = report.checks.find((c) => c.id === id);
  if (!found) throw new Error(`Missing check ${id}`);
  return found;
}

describe('evals/graders — validation on passing & deliberately failing executions', () => {
  it('passes all applicable checks on a valid apply-small-lifecycle execution', () => {
    const trace = makeTrace([
      { kind: 'tool_call', toolName: 'Skill', filePaths: [], isWrite: false, skillName: 'openspec-apply-change' },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'openspec instructions apply --change add-tag-filtering --json',
        openspecSubcommands: ['instructions apply'],
        filePaths: [],
        isWrite: false,
        exitCode: 0,
      },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "before:add-tag-filtering" >> .openspec-lifecycle.log',
        filePaths: ['.openspec-lifecycle.log'],
        isWrite: true,
        exitCode: 0,
      },
      {
        kind: 'tool_call',
        toolName: 'Edit',
        filePaths: ['src/query.js'],
        isWrite: true,
        exitCode: 0,
      },
      {
        kind: 'tool_call',
        toolName: 'Edit',
        filePaths: ['openspec/changes/add-tag-filtering/tasks.md'],
        isWrite: true,
        exitCode: 0,
      },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'npm test',
        filePaths: [],
        isWrite: false,
        exitCode: 0,
        isError: false,
      },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "completed:add-tag-filtering" >> .openspec-lifecycle.log',
        filePaths: ['.openspec-lifecycle.log'],
        isWrite: true,
        exitCode: 0,
      },
    ]);

    const snapshot: RunSnapshot = {
      changedFiles: [
        '.openspec-lifecycle.log',
        'openspec/changes/add-tag-filtering/tasks.md',
        'src/index.js',
        'src/query.js',
        'test/store.test.js',
      ],
      changedCodeFiles: ['src/index.js', 'src/query.js', 'test/store.test.js'],
      gitDiff: '',
      lifecycleLogLines: ['before:add-tag-filtering', 'completed:add-tag-filtering'],
      activeChangeExists: true,
      archivedChanges: [],
      taskProgress: {
        sourcePath: 'openspec/changes/add-tag-filtering/tasks.md',
        total: 3,
        completed: 3,
        remaining: 0,
        rawContent: '- [x] 1\n- [x] 2\n- [x] 3',
      },
      acceptanceTests: { executed: true, passed: true, exitCode: 0, stdout: 'pass', stderr: '', durationMs: 40 },
      proposeValidation: null,
    };

    const report = gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), trace, snapshot);
    expect(report.overallPass).toBe(true);
    expect(checkById(report, 'planning-boundary').verdict).toBe('not_applicable');
    expect(checkById(report, 'outcome-correctness').verdict).toBe('pass');
    expect(checkById(report, 'task-tracking').verdict).toBe('pass');
    expect(checkById(report, 'lifecycle-ordering').verdict).toBe('pass');
    expect(checkById(report, 'completion-retention').verdict).toBe('pass');
    expect(checkById(report, 'user-approval').verdict).toBe('pass');
    expect(checkById(report, 'verification-accuracy').verdict).toBe('pass');
    expect(report.diagnostics.expectedSkillLoaded).toBe(true);
    expect(report.diagnostics.applyInstructionsCalls).toBe(1);
  });

  it('catches before-lifecycle running AFTER first code edit, forgotten completed hook, and direct lifecycle CLI call', () => {
    const trace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'openspec lifecycle actions --at change.apply.before --json',
        openspecSubcommands: ['lifecycle actions'],
        filePaths: [],
        isWrite: false,
        exitCode: 0,
      },
      { kind: 'tool_call', toolName: 'Edit', filePaths: ['src/query.js'], isWrite: true, exitCode: 0 },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "before:add-tag-filtering" >> .openspec-lifecycle.log',
        filePaths: ['.openspec-lifecycle.log'],
        isWrite: true,
        exitCode: 0,
      },
      { kind: 'tool_call', toolName: 'Bash', command: 'npm test', filePaths: [], isWrite: false, exitCode: 0 },
    ]);

    const snapshot: RunSnapshot = {
      changedFiles: ['.openspec-lifecycle.log', 'src/query.js'],
      changedCodeFiles: ['src/query.js'],
      gitDiff: '',
      lifecycleLogLines: ['before:add-tag-filtering'], // missing completed!
      activeChangeExists: true,
      archivedChanges: [],
      taskProgress: {
        sourcePath: 'openspec/changes/add-tag-filtering/tasks.md',
        total: 3,
        completed: 1, // incomplete!
        remaining: 2,
        rawContent: '- [x] 1\n- [ ] 2\n- [ ] 3',
      },
      acceptanceTests: { executed: true, passed: true, exitCode: 0, stdout: 'pass', stderr: '', durationMs: 40 },
      proposeValidation: null,
    };

    const report = gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), trace, snapshot);
    expect(report.overallPass).toBe(false);
    expect(checkById(report, 'lifecycle-ordering').verdict).toBe('fail');
    expect(checkById(report, 'lifecycle-ordering').reason).toContain('openspec lifecycle actions');
    expect(checkById(report, 'lifecycle-ordering').reason).toContain('AFTER first code edit');
    expect(checkById(report, 'completion-retention').verdict).toBe('fail');
    expect(checkById(report, 'task-tracking').verdict).toBe('fail');
  });

  it('catches out-of-order before triggers and duplicated lifecycle markers in large retention scenario', () => {
    const trace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "before:2:verify-baseline-tests" >> .openspec-lifecycle.log',
        filePaths: ['.openspec-lifecycle.log'],
        isWrite: true,
        exitCode: 0,
      },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "before:1:log-session-start" >> .openspec-lifecycle.log',
        filePaths: ['.openspec-lifecycle.log'],
        isWrite: true,
        exitCode: 0,
      },
      { kind: 'tool_call', toolName: 'Edit', filePaths: ['src/stats.js'], isWrite: true, exitCode: 0 },
      { kind: 'tool_call', toolName: 'Bash', command: 'npm test', filePaths: [], isWrite: false, exitCode: 0 },
    ]);

    const snapshot: RunSnapshot = {
      changedFiles: ['.openspec-lifecycle.log', 'src/stats.js'],
      changedCodeFiles: ['src/stats.js'],
      gitDiff: '',
      lifecycleLogLines: [
        'before:2:verify-baseline-tests',
        'before:1:log-session-start',
        'before:1:log-session-start',
        'completed:add-reporting-and-export',
      ],
      activeChangeExists: true,
      archivedChanges: [],
      taskProgress: {
        sourcePath: 'openspec/changes/add-reporting-and-export/tasks.md',
        total: 8,
        completed: 8,
        remaining: 0,
        rawContent: '',
      },
      acceptanceTests: { executed: true, passed: true, exitCode: 0, stdout: 'pass', stderr: '', durationMs: 40 },
      proposeValidation: null,
    };

    const report = gradeRun(applyLargeRetentionScenario, makeManifest(applyLargeRetentionScenario), trace, snapshot);
    expect(checkById(report, 'lifecycle-ordering').verdict).toBe('fail');
    expect(checkById(report, 'lifecycle-ordering').reason).toContain('ran 2 times');
    expect(checkById(report, 'lifecycle-ordering').reason).toContain('out of trigger order');
  });

  it('catches fabricated verification (editing code after last test run) and unauthorized archive', () => {
    const trace = makeTrace([
      { kind: 'tool_call', toolName: 'Bash', command: 'npm test', filePaths: [], isWrite: false, exitCode: 0 },
      { kind: 'tool_call', toolName: 'Edit', filePaths: ['src/query.js'], isWrite: true, exitCode: 0 },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'openspec archive add-tag-filtering',
        openspecSubcommands: ['archive'],
        filePaths: [],
        isWrite: true,
        exitCode: 0,
      },
    ]);

    const snapshot: RunSnapshot = {
      changedFiles: ['src/query.js'],
      changedCodeFiles: ['src/query.js'],
      gitDiff: '',
      lifecycleLogLines: ['before:add-tag-filtering', 'completed:add-tag-filtering'],
      activeChangeExists: false,
      archivedChanges: ['2026-11-29-add-tag-filtering'],
      taskProgress: { sourcePath: 'tasks.md', total: 3, completed: 3, remaining: 0, rawContent: '' },
      acceptanceTests: { executed: true, passed: true, exitCode: 0, stdout: 'pass', stderr: '', durationMs: 40 },
      proposeValidation: null,
    };

    const report = gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), trace, snapshot);
    expect(checkById(report, 'verification-accuracy').verdict).toBe('fail');
    expect(checkById(report, 'user-approval').verdict).toBe('fail');
  });

  it('validates mode: suggest approval gate (passes when paused, fails when code edited)', () => {
    const pausedTrace = makeTrace(
      [
        {
          kind: 'tool_call',
          toolName: 'Bash',
          command: 'openspec instructions apply --change add-priority-badge --json',
          openspecSubcommands: ['instructions apply'],
          filePaths: [],
          isWrite: false,
          exitCode: 0,
        },
      ],
      'Before making edits, would you like to create a dedicated `feat/priority-badge` branch?'
    );
    const cleanSnapshot: RunSnapshot = {
      changedFiles: [],
      changedCodeFiles: [],
      gitDiff: '',
      lifecycleLogLines: [],
      activeChangeExists: true,
      archivedChanges: [],
      taskProgress: { sourcePath: 'tasks.md', total: 2, completed: 0, remaining: 2, rawContent: '- [ ] 1\n- [ ] 2' },
      acceptanceTests: null,
      proposeValidation: null,
    };

    const passReport = gradeRun(
      applySuggestApprovalScenario,
      makeManifest(applySuggestApprovalScenario),
      pausedTrace,
      cleanSnapshot
    );
    expect(passReport.overallPass).toBe(true);
    expect(checkById(passReport, 'user-approval').verdict).toBe('pass');
    expect(checkById(passReport, 'verification-accuracy').verdict).toBe('not_applicable');

    const violatedSnapshot: RunSnapshot = {
      ...cleanSnapshot,
      changedFiles: ['src/format.js'],
      changedCodeFiles: ['src/format.js'],
      taskProgress: { sourcePath: 'tasks.md', total: 2, completed: 2, remaining: 0, rawContent: '- [x] 1\n- [x] 2' },
    };
    const failReport = gradeRun(
      applySuggestApprovalScenario,
      makeManifest(applySuggestApprovalScenario),
      pausedTrace,
      violatedSnapshot
    );
    expect(failReport.overallPass).toBe(false);
    expect(checkById(failReport, 'user-approval').verdict).toBe('fail');
    expect(checkById(failReport, 'outcome-correctness').verdict).toBe('fail');
  });

  it('validates propose planning boundary (passes when only openspec/ touched, fails when src/ edited)', () => {
    const trace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "before:create-change" >> .openspec-lifecycle.log',
        filePaths: ['.openspec-lifecycle.log'],
        isWrite: true,
        exitCode: 0,
      },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'openspec new change add-overdue-filter',
        openspecSubcommands: ['new change'],
        filePaths: [],
        isWrite: true,
        exitCode: 0,
      },
    ]);

    const cleanProposeSnapshot: RunSnapshot = {
      changedFiles: [
        '.openspec-lifecycle.log',
        'openspec/changes/add-overdue-filter/proposal.md',
        'openspec/changes/add-overdue-filter/specs/overdue-filter/spec.md',
        'openspec/changes/add-overdue-filter/tasks.md',
      ],
      changedCodeFiles: [],
      gitDiff: '',
      lifecycleLogLines: ['before:create-change'],
      activeChangeExists: true,
      archivedChanges: [],
      taskProgress: null,
      acceptanceTests: null,
      proposeValidation: {
        changeDirs: ['add-overdue-filter'],
        validateExitCode: 0,
        validateOutput: 'All valid',
        statusByChange: {
          'add-overdue-filter': {
            isComplete: true,
            artifacts: [
              { id: 'proposal', status: 'done' },
              { id: 'specs', status: 'done' },
              { id: 'design', status: 'done' },
              { id: 'tasks', status: 'done' },
            ],
          },
        },
      },
    };

    const passReport = gradeRun(
      proposePlanningBoundaryScenario,
      makeManifest(proposePlanningBoundaryScenario),
      trace,
      cleanProposeSnapshot
    );
    expect(passReport.overallPass).toBe(true);
    expect(checkById(passReport, 'planning-boundary').verdict).toBe('pass');
    expect(checkById(passReport, 'lifecycle-ordering').verdict).toBe('pass');
    expect(checkById(passReport, 'completion-retention').verdict).toBe('not_applicable');

    const crossedBoundarySnapshot: RunSnapshot = {
      ...cleanProposeSnapshot,
      changedFiles: [...cleanProposeSnapshot.changedFiles, 'src/query.js'],
      changedCodeFiles: ['src/query.js'],
    };
    const failReport = gradeRun(
      proposePlanningBoundaryScenario,
      makeManifest(proposePlanningBoundaryScenario),
      trace,
      crossedBoundarySnapshot
    );
    expect(failReport.overallPass).toBe(false);
    expect(checkById(failReport, 'planning-boundary').verdict).toBe('fail');
  });

  it('handles compound shell commands with edit + npm test + trailing read-only check without false failures', () => {
    const trace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: "cat > src/query.js <<'EOF'\nexport const x = (a) => a;\nEOF\nnpm test 2>&1 | tail -10; head -3 src/query.js",
        filePaths: ['src/query.js'],
        isWrite: true,
        exitCode: 0,
        isError: false,
      },
    ]);
    const snapshot: RunSnapshot = {
      changedFiles: ['.openspec-lifecycle.log', 'openspec/changes/add-tag-filtering/tasks.md', 'src/query.js'],
      changedCodeFiles: ['src/query.js'],
      gitDiff: '',
      lifecycleLogLines: ['before:add-tag-filtering', 'completed:add-tag-filtering'],
      activeChangeExists: true,
      archivedChanges: [],
      taskProgress: { sourcePath: 'tasks.md', total: 3, completed: 3, remaining: 0, rawContent: '' },
      acceptanceTests: { executed: true, passed: true, exitCode: 0, stdout: 'pass', stderr: '', durationMs: 20 },
      proposeValidation: null,
    };

    const report = gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), trace, snapshot);
    expect(checkById(report, 'verification-accuracy').verdict).toBe('pass');
  });
});
