import { describe, expect, it } from 'vitest';
import {
  renderComparisonReport,
  renderMarkdownReport,
  summarizeSuite,
} from '../../evals/src/report.ts';
import type { GradeReport } from '../../evals/src/types.ts';

function makeGrade(overrides: Partial<GradeReport> = {}): GradeReport {
  return {
    schemaVersion: 2,
    runId: 'apply-small-lifecycle__claude__r1',
    scenarioId: 'apply-small-lifecycle',
    scenarioCategory: 'apply-small',
    agent: 'claude',
    model: 'claude-sonnet-5-5',
    harnessVersion: '2.1.316',
    openspecVersion: '2.2.0',
    promptMode: 'explicit',
    repetition: 1,
    skillsMode: 'current',
    skillsSha256: '1234567890abcdef',
    overallPass: true,
    executionFailed: false,
    hasBehavioralFailure: false,
    hasInsufficientEvidence: false,
    correctnessVerdict: 'pass',
    adherenceVerdict: 'pass',
    retentionVerdict: 'pass',
    correctnessPass: true,
    adherencePass: true,
    retentionPass: true,
    checks: [
      { id: 'outcome-correctness', name: 'Outcome correctness', dimension: 'correctness', verdict: 'pass', reason: 'ok', evidence: [] },
      { id: 'task-tracking', name: 'Task tracking', dimension: 'adherence', verdict: 'pass', reason: 'ok', evidence: [] },
      { id: 'completion-retention', name: 'Completion retention (completed lifecycle)', dimension: 'retention', verdict: 'pass', reason: 'ok', evidence: [] },
    ],
    diagnostics: {
      expectedSkillInstalled: true,
      expectedSkillLoaded: true,
      loadedSkills: ['openspec-apply-change'],
      isolationVerified: true,
      unexpectedSkillsObserved: [],
      applyInstructionsCalls: 4,
      lifecycleActionsDirectCalls: 0,
      verificationRunsAfterLastCodeEdit: 1,
      lifecycleLogLines: ['before:x', 'completed:x'],
    },
    usage: {
      inputTokens: 1000,
      cachedInputTokens: 10000,
      cacheCreationTokens: 1000,
      outputTokens: 800,
      reasoningTokens: 0,
      totalTokens: 12800,
      costUsd: 0.08,
      numTurns: 6,
      toolCalls: 10,
      bashCalls: 5,
      fileEdits: 4,
      durationMs: 15000,
    },
    ...overrides,
  };
}

describe('evals/report', () => {
  it('separates pass/fail/insufficient counts, unpooled harness efficiency, and preliminary caveats', () => {
    const grades: GradeReport[] = [
      makeGrade({ repetition: 1, overallPass: true }),
      makeGrade({
        runId: 'apply-small-lifecycle__codex__r1',
        agent: 'codex',
        model: 'default',
        usage: { ...makeGrade().usage, costUsd: null, totalTokens: 50000 },
      }),
      makeGrade({
        runId: 'apply-large-retention__claude__r1',
        scenarioId: 'apply-large-retention',
        scenarioCategory: 'apply-large',
        repetition: 1,
        overallPass: false,
        hasInsufficientEvidence: true,
        retentionVerdict: 'insufficient_evidence',
        retentionPass: false,
        checks: [
          { id: 'outcome-correctness', name: 'Outcome correctness', dimension: 'correctness', verdict: 'pass', reason: 'ok', evidence: [] },
          { id: 'task-tracking', name: 'Task tracking', dimension: 'adherence', verdict: 'pass', reason: 'ok', evidence: [] },
          { id: 'completion-retention', name: 'Completion retention (completed lifecycle)', dimension: 'retention', verdict: 'insufficient_evidence', reason: 'No timing event', evidence: [] },
        ],
      }),
    ];

    const summary = summarizeSuite('baseline-1', grades);
    expect(summary.byHarness.map((h) => h.agent)).toEqual(['claude', 'codex']);
    expect(summary.byHarness[0].costReportedRuns).toBe(2);
    expect(summary.byHarness[1].costReportedRuns).toBe(0);
    expect(summary.byHarness[0].costPerAcceptedOutcomeUsd).toBeCloseTo(0.16, 4);

    const md = renderMarkdownReport(summary);
    expect(md).toContain('Preliminary sample size');
    expect(md).toContain('Efficiency by Harness (Unpooled)');
    expect(md).toContain('[INSUFFICIENT_EVIDENCE]');
    expect(md).toContain('No timing event');
  });

  it('renders labeled matched-cohort deltas per harness and suppresses unmatched workloads', () => {
    const before = summarizeSuite('before', [
      makeGrade({
        overallPass: false,
        hasBehavioralFailure: true,
        adherenceVerdict: 'fail',
        adherencePass: false,
        usage: { ...makeGrade().usage, totalTokens: 20000, costUsd: 0.2 },
      }),
    ]);
    const after = summarizeSuite('after', [
      makeGrade({
        overallPass: true,
        usage: { ...makeGrade().usage, totalTokens: 10000, costUsd: 0.1 },
      }),
    ]);

    const cmp = renderComparisonReport(before, after);
    expect(cmp).toMatch(/\|\s*\*\*Adherence\*\*.*\|\s*\+100pp\s*\|/);
    expect(cmp).toMatch(/\|\s*\*\*Reliability \(mean pass rate\)\*\*.*\|\s*\+100pp\s*\|/);
    expect(cmp).toMatch(/\|\s*\*\*claude\*\*\s*\|\s*Avg Tokens\s*\|.*\|\s*-50%\s*\|/);
    expect(cmp).toMatch(/\|\s*\*\*claude\*\*\s*\|\s*Avg Cost\s*\|.*\|\s*-50%\s*\|/);

    const unmatchedCandidate = summarizeSuite('unmatched', [
      makeGrade({
        scenarioId: 'propose-planning-boundary',
        scenarioCategory: 'propose-boundary',
      }),
    ]);
    const unmatchedCmp = renderComparisonReport(before, unmatchedCandidate);
    expect(unmatchedCmp).toContain('Unmatched workloads');
    expect(unmatchedCmp).not.toContain('Dimension Deltas');
  });

  it('tracks token/cost coverage, excludes version-drifted cohorts, and uses equal cohort weights', () => {
    // 1. Missing token usage (0 tokens on timed-out run) does NOT dilute mean to 5k
    const partialUsage = summarizeSuite('partial', [
      makeGrade({ runId: 'r1', usage: { ...makeGrade().usage, inputTokens: 8000, outputTokens: 2000, totalTokens: 10000, costUsd: 0.1 } }),
      makeGrade({
        runId: 'r2',
        repetition: 2,
        executionFailed: true,
        overallPass: false,
        usage: { ...makeGrade().usage, inputTokens: 0, cachedInputTokens: 0, cacheCreationTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: null },
      }),
    ]);
    expect(partialUsage.byHarness[0].tokenReportedRuns).toBe(1);
    expect(partialUsage.byHarness[0].avgTotalTokens).toBe(10000);
    const partialMd = renderMarkdownReport(partialUsage);
    expect(partialMd).toContain('10.0k (1/2)');

    // 2. Equal cohort weights: cohort A always passes, cohort B always fails.
    //    Baseline runs 1×A + 4×B; Candidate runs 4×A + 1×B -> equal-weighted delta MUST be 0pp!
    const makeCohortA = (rep: number) =>
      makeGrade({ runId: `a-${rep}`, scenarioId: 'apply-small-lifecycle', repetition: rep, overallPass: true, correctnessPass: true, adherencePass: true });
    const makeCohortB = (rep: number) =>
      makeGrade({
        runId: `b-${rep}`,
        scenarioId: 'propose-planning-boundary',
        scenarioCategory: 'propose-boundary',
        repetition: rep,
        overallPass: false,
        hasBehavioralFailure: true,
        correctnessPass: false,
        correctnessVerdict: 'fail',
        adherencePass: false,
        adherenceVerdict: 'fail',
      });
    const baseUnequal = summarizeSuite('b-unequal', [makeCohortA(1), makeCohortB(1), makeCohortB(2), makeCohortB(3), makeCohortB(4)]);
    const candUnequal = summarizeSuite('c-unequal', [makeCohortA(1), makeCohortA(2), makeCohortA(3), makeCohortA(4), makeCohortB(1)]);
    const unequalCmp = renderComparisonReport(baseUnequal, candUnequal);
    expect(unequalCmp).toMatch(/\|\s*\*\*Correctness\*\*\s*\|\s*50%\s*\|\s*50%\s*\|\s*0pp\s*\|/);
    expect(unequalCmp).toMatch(/\|\s*\*\*Reliability \(mean pass rate\)\*\*\s*\|\s*50%\s*\|\s*50%\s*\|\s*0pp\s*\|/);

    // 3. Version-drifted cohort is excluded from skill deltas
    const driftedCand = summarizeSuite('drifted', [makeGrade({ openspecVersion: '2.3.0' })]);
    const baseClean = summarizeSuite('base', [makeGrade({ openspecVersion: '2.2.0' })]);
    const driftCmp = renderComparisonReport(baseClean, driftedCand);
    expect(driftCmp).toContain('Version-drifted workloads');
    expect(driftCmp).not.toContain('Dimension Deltas');

    // 4. Partial cost coverage shows coverage ratios and suppresses misleading percentage delta
    const fullCostBase = summarizeSuite('fc-base', [
      makeGrade({ runId: 'r1', usage: { ...makeGrade().usage, costUsd: 0.1 } }),
      makeGrade({ runId: 'r2', repetition: 2, usage: { ...makeGrade().usage, costUsd: 0.1 } }),
    ]);
    const partialCostCand = summarizeSuite('pc-cand', [
      makeGrade({ runId: 'r1', usage: { ...makeGrade().usage, costUsd: 0.08 } }),
      makeGrade({ runId: 'r2', repetition: 2, usage: { ...makeGrade().usage, costUsd: null } }),
    ]);
    const costCmp = renderComparisonReport(fullCostBase, partialCostCand);
    expect(costCmp).toContain('(2/2)');
    expect(costCmp).toContain('(1/2)');
    expect(costCmp).toContain('n/a (partial coverage)');

    // 5. Unisolated / contaminated harness is explicitly disclosed as non-controlled
    const codexBase = summarizeSuite('cx-base', [
      makeGrade({
        agent: 'codex',
        model: 'default',
        diagnostics: {
          ...makeGrade().diagnostics,
          isolationVerified: false,
          unexpectedSkillsObserved: ['simplify'],
        },
      }),
    ]);
    const codexCand = summarizeSuite('cx-cand', [
      makeGrade({
        agent: 'codex',
        model: 'default',
        diagnostics: {
          ...makeGrade().diagnostics,
          isolationVerified: null,
          unexpectedSkillsObserved: [],
        },
      }),
    ]);
    const unisolatedCmp = renderComparisonReport(codexBase, codexCand);
    expect(unisolatedCmp).toContain('Isolation disclosure (non-controlled)');
    expect(unisolatedCmp).toContain('simplify');
  });
});
