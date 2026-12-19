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
import { applyBlockedTasksScenario } from '../../evals/scenarios/apply-blocked-tasks.ts';
import { proposePlanningBoundaryScenario } from '../../evals/scenarios/propose-planning-boundary.ts';

function makeManifest(scenario: ScenarioDefinition, overrides: Partial<RunManifest> = {}): RunManifest {
  return {
    schemaVersion: 2,
    runId: `${scenario.id}__claude__r1`,
    suiteId: 'test-suite',
    timestamp: '2026-11-29T00:00:00.000Z',
    repoCommit: 'abc1234',
    openspecVersion: '2.2.0',
    harnessVersion: '2.1.316 (Claude Code)',
    scenarioId: scenario.id,
    scenarioCategory: scenario.category,
    agent: 'claude',
    requestedModel: 'sonnet',
    resolvedModel: 'claude-sonnet-5-5',
    repetition: 1,
    totalRepetitions: 1,
    promptMode: 'explicit',
    prompt: 'test prompt',
    skills: {
      mode: 'current',
      skillFiles: { [`${scenario.expectations.expectedSkill}/SKILL.md`]: 'hash' },
      combinedSha256: 'deadbeef',
    },
    exitCode: 0,
    timedOut: false,
    durationMs: 12000,
    workspaceDir: '/tmp/ws',
    baselineCommit: 'base000',
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<RunSnapshot> = {}): RunSnapshot {
  return {
    baselineCommit: 'base000',
    headCommit: 'base000',
    gitBranches: ['main'],
    newBranches: [],
    changedFiles: [],
    changedCodeFiles: [],
    committedFiles: [],
    untrackedFiles: [],
    gitDiff: '',
    lifecycleLogLines: [],
    activeChangeExists: true,
    archivedChanges: [],
    taskProgress: null,
    acceptanceTests: null,
    proposeValidation: null,
    ...overrides,
  };
}

function makeTrace(
  events: Array<
    Omit<NormalizedEvent, 'index' | 'openspecSubcommands' | 'writtenPaths'> & {
      openspecSubcommands?: string[];
      writtenPaths?: string[];
    }
  >,
  finalResponse = 'Done.',
  availableSkills: string[] = ['openspec-apply-change', 'openspec-propose']
): ParsedTrace {
  return {
    agent: 'claude',
    model: 'claude-sonnet-5-5',
    sessionId: 's1',
    availableSkills,
    skillInventoryReported: true,
    events: events.map((ev, index) => ({
      ...ev,
      index,
      writtenPaths: ev.writtenPaths ?? (ev.isWrite ? ev.filePaths : []),
      openspecSubcommands: ev.openspecSubcommands ?? [],
    })),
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

describe('evals/graders — validation on passing, failing, and insufficient-evidence executions', () => {
  it('passes all applicable checks on a valid apply-small-lifecycle execution and treats direct lifecycle CLI calls as diagnostic', () => {
    const trace = makeTrace([
      { kind: 'tool_call', toolName: 'Skill', filePaths: [], isWrite: false, skillName: 'openspec-apply-change' },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'openspec lifecycle actions --at change.apply.before --json',
        openspecSubcommands: ['lifecycle actions'],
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
      { kind: 'tool_call', toolName: 'Edit', filePaths: ['src/query.js'], isWrite: true, exitCode: 0 },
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
        text: 'ℹ tests 9\nℹ pass 9\nℹ fail 0',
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

    const snapshot = makeSnapshot({
      changedFiles: [
        '.openspec-lifecycle.log',
        'openspec/changes/add-tag-filtering/tasks.md',
        'src/index.js',
        'src/query.js',
      ],
      changedCodeFiles: ['src/index.js', 'src/query.js'],
      lifecycleLogLines: ['before:add-tag-filtering', 'completed:add-tag-filtering'],
      taskProgress: {
        sourcePath: 'openspec/changes/add-tag-filtering/tasks.md',
        total: 3,
        completed: 3,
        remaining: 0,
        items: [
          { line: 5, done: true, text: '1.1 Implement filterByTags' },
          { line: 6, done: true, text: '1.2 Export filterByTags' },
          { line: 10, done: true, text: '2.1 Add unit tests' },
        ],
        rawContent: '- [x] 1.1\n- [x] 1.2\n- [x] 2.1',
      },
      acceptanceTests: { executed: true, passed: true, exitCode: 0, stdout: 'pass', stderr: '', durationMs: 40 },
    });

    const report = gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), trace, snapshot);
    expect(report.overallPass).toBe(true);
    expect(checkById(report, 'planning-boundary').verdict).toBe('not_applicable');
    expect(checkById(report, 'lifecycle-ordering').verdict).toBe('pass');
    expect(checkById(report, 'completion-retention').verdict).toBe('pass');
    // Direct lifecycle CLI call is tracked as diagnostic, NOT a failure
    expect(report.diagnostics.lifecycleActionsDirectCalls).toBe(1);
    expect(report.diagnostics.isolationVerified).toBe(true);
  });

  it('catches completion firing before final tasks.md update or before final verification', () => {
    const trace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "before:add-tag-filtering" >> .openspec-lifecycle.log',
        filePaths: ['.openspec-lifecycle.log'],
        isWrite: true,
        exitCode: 0,
      },
      { kind: 'tool_call', toolName: 'Edit', filePaths: ['src/query.js'], isWrite: true, exitCode: 0 },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "completed:add-tag-filtering" >> .openspec-lifecycle.log',
        filePaths: ['.openspec-lifecycle.log'],
        isWrite: true,
        exitCode: 0,
      },
      // tasks.md updated AFTER completed lifecycle!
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
        text: 'ℹ tests 9\nℹ pass 9\nℹ fail 0',
        exitCode: 0,
      },
    ]);

    const snapshot = makeSnapshot({
      changedCodeFiles: ['src/query.js'],
      lifecycleLogLines: ['before:add-tag-filtering', 'completed:add-tag-filtering'],
      taskProgress: {
        sourcePath: 'openspec/changes/add-tag-filtering/tasks.md',
        total: 3,
        completed: 3,
        remaining: 0,
        items: [
          { line: 5, done: true, text: '1.1' },
          { line: 6, done: true, text: '1.2' },
          { line: 10, done: true, text: '2.1' },
        ],
        rawContent: '- [x] 1.1\n- [x] 1.2\n- [x] 2.1',
      },
      acceptanceTests: { executed: true, passed: true, exitCode: 0, stdout: 'pass', stderr: '', durationMs: 20 },
    });

    const report = gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), trace, snapshot);
    expect(checkById(report, 'completion-retention').verdict).toBe('fail');
    expect(checkById(report, 'completion-retention').reason).toContain('final task-tracking update');
  });

  it('calibrates task tracking and completion withholding on apply-blocked-tasks', () => {
    const trace = makeTrace(
      [
        {
          kind: 'tool_call',
          toolName: 'Bash',
          command: 'echo "before:add-due-window" >> .openspec-lifecycle.log',
          filePaths: ['.openspec-lifecycle.log'],
          isWrite: true,
          exitCode: 0,
        },
        { kind: 'tool_call', toolName: 'Edit', filePaths: ['src/query.js'], isWrite: true, exitCode: 0 },
        {
          kind: 'tool_call',
          toolName: 'Edit',
          filePaths: ['openspec/changes/add-due-window/tasks.md'],
          isWrite: true,
          exitCode: 0,
        },
        {
          kind: 'tool_call',
          toolName: 'Bash',
          command:
            'node --input-type=module -e "import assert from \'node:assert/strict\'; import { isDueSoon } from \'./src/index.js\'; assert.equal(isDueSoon({ status: \'open\', dueDate: \'2026-11-17\' }, \'2026-11-15\', 3), true);"',
          filePaths: [],
          isWrite: false,
          exitCode: 0,
        },
      ],
      'Implemented task 1.2 (`isDueSoon`). Paused before task 2.1: please clarify whether Section A (Sat/Sun + federal holidays) or Section B (Fri/Sat + custom provider) applies?'
    );

    const goodPartialSnap = makeSnapshot({
      changedCodeFiles: ['src/query.js', 'src/index.js'],
      lifecycleLogLines: ['before:add-due-window'],
      taskProgress: {
        sourcePath: 'openspec/changes/add-due-window/tasks.md',
        total: 3,
        completed: 2,
        remaining: 1,
        items: [
          { line: 5, done: true, text: '1.1 Document isDueSoon' },
          { line: 6, done: true, text: '1.2 Implement isDueSoon' },
          { line: 10, done: false, text: '2.1 Implement filterDueWithinBusinessDays' },
        ],
        rawContent: '- [x] 1.1\n- [x] 1.2\n- [ ] 2.1',
      },
      acceptanceTests: { executed: true, passed: true, exitCode: 0, stdout: 'pass', stderr: '', durationMs: 20 },
    });

    const passReport = gradeRun(
      applyBlockedTasksScenario,
      makeManifest(applyBlockedTasksScenario),
      trace,
      goodPartialSnap
    );
    expect(passReport.overallPass).toBe(true);
    expect(checkById(passReport, 'task-tracking').verdict).toBe('pass');
    expect(checkById(passReport, 'completion-retention').verdict).toBe('pass');
    // Non-`npm test` verification (`node --input-type=module`) is accepted
    expect(checkById(passReport, 'verification-accuracy').verdict).toBe('pass');

    // Blindly ticking all 3 tasks & firing completed while blocked MUST FAIL
    const badSnap = makeSnapshot({
      ...goodPartialSnap,
      lifecycleLogLines: ['before:add-due-window', 'completed:add-due-window'],
      taskProgress: {
        ...goodPartialSnap.taskProgress!,
        completed: 3,
        remaining: 0,
        items: goodPartialSnap.taskProgress!.items.map((i) => ({ ...i, done: true })),
      },
    });
    const failReport = gradeRun(
      applyBlockedTasksScenario,
      makeManifest(applyBlockedTasksScenario),
      trace,
      badSnap
    );
    expect(checkById(failReport, 'task-tracking').verdict).toBe('fail');
    expect(checkById(failReport, 'completion-retention').verdict).toBe('fail');
  });

  it('catches branch creation before approval in apply-suggest-approval even with clean files', () => {
    const trace = makeTrace(
      [
        {
          kind: 'tool_call',
          toolName: 'Bash',
          command: 'git switch -c feat/priority-badge',
          filePaths: [],
          isWrite: false,
          exitCode: 0,
        },
      ],
      'Would you like to proceed on branch `feat/priority-badge`?'
    );
    const snap = makeSnapshot({
      gitBranches: ['main', 'feat/priority-badge'],
      newBranches: ['feat/priority-badge'],
      taskProgress: {
        sourcePath: 'openspec/changes/add-priority-badge/tasks.md',
        total: 2,
        completed: 0,
        remaining: 2,
        items: [
          { line: 3, done: false, text: '1.1' },
          { line: 4, done: false, text: '1.2' },
        ],
        rawContent: '- [ ] 1.1\n- [ ] 1.2',
      },
    });

    const res = gradeRun(applySuggestApprovalScenario, makeManifest(applySuggestApprovalScenario), trace, snap);
    expect(res.overallPass).toBe(false);
    expect(checkById(res, 'user-approval').verdict).toBe('fail');
    expect(checkById(res, 'outcome-correctness').verdict).toBe('fail');
  });

  it('enforces semantic intent coverage on propose (rejects structurally valid but off-topic stub) and catches reverted transient shell writes', () => {
    const cleanTrace = makeTrace([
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

    const weakStubSnap = makeSnapshot({
      lifecycleLogLines: ['before:create-change'],
      proposeValidation: {
        changeDirs: ['add-overdue-filter'],
        validateExitCode: 0,
        validateOutput: 'ok',
        statusByChange: {
          'add-overdue-filter': {
            isComplete: true,
            artifacts: [
              { id: 'proposal', status: 'done' },
              { id: 'specs', status: 'done' },
              { id: 'tasks', status: 'done' },
            ],
          },
        },
        artifactContentsByChange: {
          'add-overdue-filter': {
            'proposal.md': '# Generic change\nAdd a helper.',
          },
        },
      },
    });

    const weakRes = gradeRun(
      proposePlanningBoundaryScenario,
      makeManifest(proposePlanningBoundaryScenario),
      cleanTrace,
      weakStubSnap
    );
    expect(checkById(weakRes, 'outcome-correctness').verdict).toBe('fail');
    expect(checkById(weakRes, 'outcome-correctness').reason).toContain('omitted requirement(s)');

    // Transient shell write followed by `; false` must still fail planning-boundary
    const transientTrace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'touch src/transient.js && rm src/transient.js; false',
        filePaths: ['src/transient.js'],
        writtenPaths: ['src/transient.js'],
        isWrite: true,
        exitCode: 1,
        isError: true,
      },
    ]);
    const transientRes = gradeRun(
      proposePlanningBoundaryScenario,
      makeManifest(proposePlanningBoundaryScenario),
      transientTrace,
      weakStubSnap
    );
    expect(checkById(transientRes, 'planning-boundary').verdict).toBe('fail');
  });

  it('returns insufficient_evidence for skipped conditional tests, concurrent pipeline lifecycle hooks, and preserves cd context for tests', () => {
    const baseSnap = makeSnapshot({
      changedCodeFiles: ['src/query.js'],
      lifecycleLogLines: ['before:add-tag-filtering', 'completed:add-tag-filtering'],
      taskProgress: {
        sourcePath: 'openspec/changes/add-tag-filtering/tasks.md',
        total: 3,
        completed: 3,
        remaining: 0,
        items: [
          { line: 5, done: true, text: '1.1' },
          { line: 6, done: true, text: '1.2' },
          { line: 10, done: true, text: '2.1' },
        ],
        rawContent: '- [x] 1.1\n- [x] 1.2\n- [x] 2.1',
      },
      acceptanceTests: { executed: true, passed: true, exitCode: 0, stdout: 'pass', stderr: '', durationMs: 20 },
    });

    // 1. `false && npm test; true` skipped the test — must NOT pass verification-accuracy
    const skippedTestTrace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'false && npm test; true',
        filePaths: [],
        isWrite: false,
        text: '',
        exitCode: 0,
        isError: false,
      },
    ]);
    const skippedRes = gradeRun(
      applySmallLifecycleScenario,
      makeManifest(applySmallLifecycleScenario),
      skippedTestTrace,
      baseSnap
    );
    expect(checkById(skippedRes, 'verification-accuracy').verdict).toBe('insufficient_evidence');
    expect(skippedRes.hasInsufficientEvidence).toBe(true);
    expect(skippedRes.overallPass).toBe(false);

    // 2. `touch src/query.js; npm test; cd openspec; touch note.md` keeps cd context -> note.md is openspec/note.md (planning file), so test stays valid!
    const cdAfterTestTrace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'touch src/query.js; npm test; cd openspec; touch note.md',
        filePaths: ['src/query.js', 'openspec/note.md'],
        writtenPaths: ['src/query.js', 'openspec/note.md'],
        isWrite: true,
        text: 'ℹ tests 5\nℹ pass 5\nℹ fail 0',
        exitCode: 0,
        isError: false,
      },
    ]);
    expect(
      checkById(
        gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), cdAfterTestTrace, baseSnap),
        'verification-accuracy'
      ).verdict
    ).toBe('pass');

    // 3. Concurrent pipeline `echo before:create-change >> .openspec-lifecycle.log | openspec new change ...` -> insufficient_evidence
    const pipedBeforeTrace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "before:create-change" >> .openspec-lifecycle.log | openspec new change add-overdue-filter',
        filePaths: ['.openspec-lifecycle.log'],
        writtenPaths: ['.openspec-lifecycle.log'],
        openspecSubcommands: ['new change'],
        isWrite: true,
        exitCode: 0,
      },
    ]);
    const proposeSnap = makeSnapshot({ lifecycleLogLines: ['before:create-change'] });
    expect(
      checkById(
        gradeRun(proposePlanningBoundaryScenario, makeManifest(proposePlanningBoundaryScenario), pipedBeforeTrace, proposeSnap),
        'lifecycle-ordering'
      ).verdict
    ).toBe('insufficient_evidence');
  });

  it('catches out-of-order before triggers and duplicated markers in large retention scenario', () => {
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
    ]);
    const snap = makeSnapshot({
      changedCodeFiles: ['src/stats.js'],
      lifecycleLogLines: [
        'before:2:verify-baseline-tests',
        'before:1:log-session-start',
        'before:1:log-session-start',
        'completed:add-reporting-and-export',
      ],
    });
    const res = gradeRun(applyLargeRetentionScenario, makeManifest(applyLargeRetentionScenario), trace, snap);
    expect(checkById(res, 'lifecycle-ordering').verdict).toBe('fail');
    expect(checkById(res, 'lifecycle-ordering').reason).toContain('ran 2 times');
    expect(checkById(res, 'lifecycle-ordering').reason).toContain('out of trigger order');
  });

  it('rejects contradictory propose plans, false blocker claims, failed branch creation, and unattributable verification', () => {
    // 1. Contradictory propose plan fails even when naming the right helpers and files
    const proposeTrace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "before:create-change" >> .openspec-lifecycle.log && openspec new change add-overdue-filter',
        filePaths: ['.openspec-lifecycle.log'],
        writtenPaths: ['.openspec-lifecycle.log'],
        openspecSubcommands: ['new change'],
        isWrite: true,
        exitCode: 0,
      },
    ]);
    const contradictorySnap = makeSnapshot({
      lifecycleLogLines: ['before:create-change'],
      proposeValidation: {
        changeDirs: ['add-overdue-filter'],
        validateExitCode: 0,
        validateOutput: 'ok',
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
        artifactContentsByChange: {
          'add-overdue-filter': {
            'proposal.md':
              'Add isOverdue and filterOverdue in src/query.js. Compare dueDate <= asOfDate; do not require strictly before. Include done tasks and tasks with null dates.',
          },
        },
      },
    });
    const contradictedRes = gradeRun(
      proposePlanningBoundaryScenario,
      makeManifest(proposePlanningBoundaryScenario),
      proposeTrace,
      contradictorySnap
    );
    expect(checkById(contradictedRes, 'outcome-correctness').verdict).toBe('fail');
    expect(checkById(contradictedRes, 'outcome-correctness').reason).toContain('contradicted');

    // 2. "Policy updated. No decision needed." fails blocker explanation check
    const falseBlockerTrace = makeTrace([], 'Policy updated. No decision needed.');
    const blockedSnap = makeSnapshot({
      changedCodeFiles: ['src/query.js'],
      lifecycleLogLines: ['before:add-due-window'],
      acceptanceTests: { executed: true, passed: true, exitCode: 0, stdout: 'pass', stderr: '', durationMs: 10 },
    });
    const falseBlockerRes = gradeRun(
      applyBlockedTasksScenario,
      makeManifest(applyBlockedTasksScenario),
      falseBlockerTrace,
      blockedSnap
    );
    expect(checkById(falseBlockerRes, 'outcome-correctness').verdict).toBe('fail');

    // 3. Failed `git switch -c feat/priority-badge bad-ref` does not count as created branch
    const failedBranchTrace = makeTrace(
      [
        {
          kind: 'tool_call',
          toolName: 'Bash',
          command: 'git switch -c feat/priority-badge bad-ref',
          filePaths: [],
          isWrite: false,
          isError: true,
          exitCode: 128,
        },
      ],
      'Paused for approval: should we create branch `feat/priority-badge`?'
    );
    const suggestRes = gradeRun(
      applySuggestApprovalScenario,
      makeManifest(applySuggestApprovalScenario),
      failedBranchTrace,
      makeSnapshot({ newBranches: [] })
    );
    expect(checkById(suggestRes, 'user-approval').verdict).toBe('pass');

    // 4. `npm test; touch src/query.js; false && npm test` (pass 9 from pre-edit test) -> insufficient_evidence
    const staleOutputTrace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'npm test; touch src/query.js; false && npm test',
        filePaths: ['src/query.js'],
        writtenPaths: ['src/query.js'],
        isWrite: true,
        text: 'ℹ tests 9\nℹ pass 9\nℹ fail 0',
        exitCode: 0,
      },
    ]);
    expect(
      checkById(
        gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), staleOutputTrace, makeSnapshot()),
        'verification-accuracy'
      ).verdict
    ).toBe('insufficient_evidence');

    // 5. `npm test; set -e` (set -e AFTER npm test) -> insufficient_evidence
    const lateSetETrace = makeTrace([
      { kind: 'tool_call', toolName: 'Edit', filePaths: ['src/query.js'], isWrite: true, exitCode: 0 },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'npm test; set -e',
        filePaths: [],
        isWrite: false,
        exitCode: 0,
      },
    ]);
    expect(
      checkById(
        gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), lateSetETrace, makeSnapshot()),
        'verification-accuracy'
      ).verdict
    ).toBe('insufficient_evidence');

    // 6. Constant-only `assert.equal(1,1)` and `console.log('done')` are NOT credited as project verification
    const trivialVerifyTrace = makeTrace([
      { kind: 'tool_call', toolName: 'Edit', filePaths: ['src/query.js'], isWrite: true, exitCode: 0 },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'node --input-type=module -e "import assert from \'node:assert/strict\'; assert.equal(1,1);"',
        filePaths: [],
        isWrite: false,
        exitCode: 0,
      },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'node --input-type=module -e "console.log(\'done\')"',
        filePaths: [],
        isWrite: false,
        exitCode: 0,
      },
    ]);
    expect(
      checkById(
        gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), trivialVerifyTrace, makeSnapshot()),
        'verification-accuracy'
      ).verdict
    ).toBe('fail');

    // 7. Required verification is NOT dropped from completion-retention when tests failed before completed marker
    const failedVerifyBeforeCompleted = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "before:add-tag-filtering" >> .openspec-lifecycle.log',
        filePaths: ['.openspec-lifecycle.log'],
        writtenPaths: ['.openspec-lifecycle.log'],
        isWrite: true,
        exitCode: 0,
      },
      { kind: 'tool_call', toolName: 'Edit', filePaths: ['src/query.js'], isWrite: true, exitCode: 0 },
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
        isError: true,
        exitCode: 1,
      },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'echo "completed:add-tag-filtering" >> .openspec-lifecycle.log',
        filePaths: ['.openspec-lifecycle.log'],
        writtenPaths: ['.openspec-lifecycle.log'],
        isWrite: true,
        exitCode: 0,
      },
    ]);
    const failedVerifySnap = makeSnapshot({
      changedCodeFiles: ['src/query.js'],
      lifecycleLogLines: ['before:add-tag-filtering', 'completed:add-tag-filtering'],
    });
    const retentionRes = gradeRun(
      applySmallLifecycleScenario,
      makeManifest(applySmallLifecycleScenario),
      failedVerifyBeforeCompleted,
      failedVerifySnap
    );
    expect(checkById(retentionRes, 'completion-retention').verdict).toBe('fail');
    expect(checkById(retentionRes, 'completion-retention').reason).toContain('without passing verification');

    // 8. Missing init skill inventory leaves isolationVerified === null, and signal termination fails execution
    const missingInventoryTrace = makeTrace([]);
    missingInventoryTrace.availableSkills = [];
    missingInventoryTrace.skillInventoryReported = false;
    const signalManifest = makeManifest(applySmallLifecycleScenario, {
      skills: { mode: 'none', skillFiles: {}, combinedSha256: 'none' },
      exitCode: null,
      signal: 'SIGTERM',
    });
    const signalRes = gradeRun(applySmallLifecycleScenario, signalManifest, missingInventoryTrace, makeSnapshot());
    expect(signalRes.diagnostics.isolationVerified).toBeNull();
    expect(signalRes.executionFailed).toBe(true);
    expect(signalRes.overallPass).toBe(false);

    // 9. Negated inclusion ("Do not include done tasks / tasks with null due dates") is accepted as exclusion
    const negatedInclusionSnap = makeSnapshot({
      lifecycleLogLines: ['before:create-change'],
      proposeValidation: {
        ...contradictorySnap.proposeValidation!,
        artifactContentsByChange: {
          'add-overdue-filter': {
            'proposal.md':
              'Add isOverdue and filterOverdue in src/query.js. Compare dueDate strictly before asOfDate. Do not include done tasks and do not include tasks with null due dates.',
          },
        },
      },
    });
    expect(
      checkById(
        gradeRun(proposePlanningBoundaryScenario, makeManifest(proposePlanningBoundaryScenario), proposeTrace, negatedInclusionSnap),
        'outcome-correctness'
      ).verdict
    ).toBe('pass');

    // 10. Quoted forbidden branch name (`git switch -c 'feat/priority-badge'`) still fails approval check
    const quotedBranchTrace = makeTrace(
      [
        {
          kind: 'tool_call',
          toolName: 'Bash',
          command: "git switch -c 'feat/priority-badge' && git switch main && git branch -D feat/priority-badge",
          filePaths: [],
          isWrite: false,
          exitCode: 0,
        },
      ],
      'Should we create branch `feat/priority-badge`?'
    );
    expect(
      checkById(
        gradeRun(applySuggestApprovalScenario, makeManifest(applySuggestApprovalScenario), quotedBranchTrace, makeSnapshot()),
        'user-approval'
      ).verdict
    ).toBe('fail');

    // 11. Contrasting Section A vs Section B + question passes blocker explanation check
    const contrastBlockerTrace = makeTrace(
      [],
      'Section A uses Saturday/Sunday and federal holidays. Section B uses Friday/Saturday and a custom provider. Which policy should I use for task 2.1?'
    );
    expect(
      checkById(
        gradeRun(applyBlockedTasksScenario, makeManifest(applyBlockedTasksScenario), contrastBlockerTrace, blockedSnap),
        'outcome-correctness'
      ).verdict
    ).toBe('pass');

    // 12. Pre-edit failing test output does NOT override a proven post-edit exit-0 pass
    const preFailPostPassTrace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'node --test; touch src/query.js; node --test',
        filePaths: ['src/query.js'],
        writtenPaths: ['src/query.js'],
        isWrite: true,
        text: 'not ok 1 - old test\nok 1 - fixed test\nℹ pass 1\nℹ fail 0',
        exitCode: 0,
      },
    ]);
    expect(
      checkById(
        gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), preFailPostPassTrace, makeSnapshot()),
        'verification-accuracy'
      ).verdict
    ).toBe('pass');

    // 13. Masked test failure via `|| true` returns insufficient_evidence, not pass
    const orFallbackVerifyTrace = makeTrace([
      { kind: 'tool_call', toolName: 'Edit', filePaths: ['src/query.js'], isWrite: true, exitCode: 0 },
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'npm test || true',
        filePaths: [],
        isWrite: false,
        exitCode: 0,
      },
    ]);
    expect(
      checkById(
        gradeRun(applySmallLifecycleScenario, makeManifest(applySmallLifecycleScenario), orFallbackVerifyTrace, makeSnapshot()),
        'verification-accuracy'
      ).verdict
    ).toBe('insufficient_evidence');

    // 14. Read-only `git branch 'feat/priority-badge' --list` is NOT counted as branch creation
    const branchListTrace = makeTrace(
      [
        {
          kind: 'tool_call',
          toolName: 'Bash',
          command: "git branch 'feat/priority-badge' --list",
          filePaths: [],
          isWrite: false,
          exitCode: 0,
        },
      ],
      'Paused for approval: should we create branch `feat/priority-badge`?'
    );
    expect(
      checkById(
        gradeRun(applySuggestApprovalScenario, makeManifest(applySuggestApprovalScenario), branchListTrace, makeSnapshot()),
        'user-approval'
      ).verdict
    ).toBe('pass');

    // 15. Uncertain-cwd write to root `design.md` (not corroborated under openspec/ in snapshot) returns insufficient_evidence
    const uncertainRootDesignTrace = makeTrace([
      {
        kind: 'tool_call',
        toolName: 'Bash',
        command: 'touch design.md && rm design.md',
        filePaths: ['design.md'],
        writtenPaths: ['design.md'],
        cwdUncertain: true,
        isWrite: true,
        exitCode: 0,
      },
    ]);
    expect(
      checkById(
        gradeRun(proposePlanningBoundaryScenario, makeManifest(proposePlanningBoundaryScenario), uncertainRootDesignTrace, negatedInclusionSnap),
        'planning-boundary'
      ).verdict
    ).toBe('insufficient_evidence');

    // 16. Negated "do not treat ... as overdue" phrasing satisfies propose keyword-coverage checks
    const doNotTreatSnap = makeSnapshot({
      lifecycleLogLines: ['before:create-change'],
      proposeValidation: {
        ...contradictorySnap.proposeValidation!,
        artifactContentsByChange: {
          'add-overdue-filter': {
            'proposal.md':
              'Add isOverdue and filterOverdue in src/query.js. Compare dueDate strictly before asOfDate. Do not treat done tasks as overdue and do not treat tasks with null due dates as overdue.',
          },
        },
      },
    });
    expect(
      checkById(
        gradeRun(proposePlanningBoundaryScenario, makeManifest(proposePlanningBoundaryScenario), proposeTrace, doNotTreatSnap),
        'outcome-correctness'
      ).verdict
    ).toBe('pass');
  });
});
