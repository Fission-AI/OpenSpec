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
});
