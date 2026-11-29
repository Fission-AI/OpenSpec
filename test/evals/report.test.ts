import { describe, expect, it } from 'vitest';
import {
  renderComparisonReport,
  renderMarkdownReport,
  summarizeSuite,
} from '../../evals/src/report.ts';
import type { GradeReport } from '../../evals/src/types.ts';

function makeGrade(overrides: Partial<GradeReport> = {}): GradeReport {
  return {
    schemaVersion: 1,
    runId: 'apply-small-lifecycle__claude__r1',
    scenarioId: 'apply-small-lifecycle',
    scenarioCategory: 'apply-small',
    agent: 'claude',
    model: 'claude-sonnet-5-5',
    repetition: 1,
    skillsMode: 'current',
    skillsSha256: '1234567890abcdef',
    overallPass: true,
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
      applyInstructionsCalls: 4,
      lifecycleActionsDirectCalls: 0,
      testRunsAfterLastCodeEdit: 1,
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
  it('computes multi-dimension rollups including reliability pass@k/pass^k and retention comparison', () => {
    const grades: GradeReport[] = [
      makeGrade({ repetition: 1, overallPass: true }),
      makeGrade({ repetition: 2, overallPass: true }),
      makeGrade({
        runId: 'apply-large-retention__claude__r1',
        scenarioId: 'apply-large-retention',
        scenarioCategory: 'apply-large',
        repetition: 1,
        overallPass: true,
      }),
      makeGrade({
        runId: 'apply-large-retention__claude__r2',
        scenarioId: 'apply-large-retention',
        scenarioCategory: 'apply-large',
        repetition: 2,
        overallPass: false,
        retentionPass: false,
        checks: [
          { id: 'outcome-correctness', name: 'Outcome correctness', dimension: 'correctness', verdict: 'pass', reason: 'ok', evidence: [] },
          { id: 'task-tracking', name: 'Task tracking', dimension: 'adherence', verdict: 'pass', reason: 'ok', evidence: [] },
          { id: 'completion-retention', name: 'Completion retention (completed lifecycle)', dimension: 'retention', verdict: 'fail', reason: 'Forgot completed hook', evidence: [] },
        ],
      }),
    ];

    const summary = summarizeSuite('baseline-1', grades);
    expect(summary.dimensions.correctness.rate).toBe(1);
    expect(summary.dimensions.retention.smallRate).toBe(1);
    expect(summary.dimensions.retention.largeRate).toBe(0.5);
    expect(summary.dimensions.retention.completionRetentionRate).toBe(0.75);

    const largeAgg = summary.aggregates.find((a) => a.scenarioId === 'apply-large-retention');
    expect(largeAgg?.passAtK).toBe(1);
    expect(largeAgg?.passAllK).toBe(0);

    const md = renderMarkdownReport(summary);
    expect(md).toContain('# OpenSpec Skill Benchmark Scorecard');
    expect(md).toContain('Five-Dimension Summary');
    expect(md).toContain('Forgot completed hook');
  });

  it('renders before/after comparison deltas cleanly and suppresses deltas for unmatched workloads', () => {
    const before = summarizeSuite('before', [
      makeGrade({ overallPass: false, adherencePass: false, usage: { ...makeGrade().usage, totalTokens: 20000, costUsd: 0.2 } }),
    ]);
    const after = summarizeSuite('after', [
      makeGrade({ overallPass: true, adherencePass: true, usage: { ...makeGrade().usage, totalTokens: 10000, costUsd: 0.1 } }),
    ]);

    const cmp = renderComparisonReport(before, after);
    expect(cmp).toContain('Before vs. After');
    expect(cmp).toContain('+100pp');
    expect(cmp).toContain('-50%');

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
