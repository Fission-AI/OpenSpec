import type {
  AgentName,
  CheckRollupCounts,
  GradeReport,
  HarnessEfficiencySummary,
  ScenarioAgentAggregate,
  SuiteSummary,
} from './types.ts';
import { getScenarioById } from '../scenarios/index.ts';

function pct(rate: number | null): string {
  if (rate === null || Number.isNaN(rate)) return 'N/A';
  return `${Math.round(rate * 100)}%`;
}

function fmtMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function fmtTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return `${Math.round(tokens)}`;
}

function fmtCost(usd: number | null): string {
  if (usd === null) return 'n/a';
  return `$${usd.toFixed(3)}`;
}

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((sum, n) => sum + n, 0) / nums.length;
}

function fmtDeltaPct(before: number | null, after: number | null): string {
  if (before === null || after === null) return 'n/a';
  const diff = Math.round((after - before) * 100);
  if (diff === 0) return '0pp';
  return `${diff > 0 ? '+' : ''}${diff}pp`;
}

function fmtDeltaRatio(before: number, after: number): string {
  if (before === 0) return after === 0 ? '0%' : '+∞';
  const diff = Math.round(((after - before) / before) * 100);
  if (diff === 0) return '0%';
  return `${diff > 0 ? '+' : ''}${diff}%`;
}

function computeCheckCounts(grades: GradeReport[], checkId: string): CheckRollupCounts {
  let passed = 0;
  let failed = 0;
  let insufficient = 0;
  let notApplicable = 0;
  for (const g of grades) {
    const c = g.checks.find((x) => x.id === checkId);
    if (!c || c.verdict === 'not_applicable') {
      notApplicable++;
    } else if (c.verdict === 'pass') {
      passed++;
    } else if (c.verdict === 'fail') {
      failed++;
    } else {
      insufficient++;
    }
  }
  const applicable = passed + failed + insufficient;
  return {
    passed,
    failed,
    insufficient,
    notApplicable,
    applicable,
    rate: applicable > 0 ? passed / applicable : null,
  };
}

function buildHarnessEfficiency(grades: GradeReport[]): HarnessEfficiencySummary[] {
  const byAgent = new Map<AgentName, GradeReport[]>();
  for (const g of grades) {
    const list = byAgent.get(g.agent) ?? [];
    list.push(g);
    byAgent.set(g.agent, list);
  }

  const summaries: HarnessEfficiencySummary[] = [];
  for (const [agent, list] of [...byAgent.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const acceptedRuns = list.filter((g) => g.overallPass).length;
    const costs = list.map((g) => g.usage.costUsd).filter((c): c is number => c !== null);
    const totalCostUsd = costs.length > 0 ? costs.reduce((s, c) => s + c, 0) : null;
    const avgCostUsd = costs.length > 0 ? avg(costs) : null;
    // Cost per accepted outcome includes failed-run spend (only when all runs report cost)
    const costPerAcceptedOutcomeUsd =
      totalCostUsd !== null && costs.length === list.length && acceptedRuns > 0
        ? totalCostUsd / acceptedRuns
        : null;

    summaries.push({
      agent,
      models: Array.from(new Set(list.map((g) => g.model))).sort(),
      runs: list.length,
      acceptedRuns,
      avgDurationMs: avg(list.map((g) => g.usage.durationMs)),
      avgInputTokens: avg(list.map((g) => g.usage.inputTokens)),
      avgCachedInputTokens: avg(list.map((g) => g.usage.cachedInputTokens)),
      avgCacheCreationTokens: avg(list.map((g) => g.usage.cacheCreationTokens)),
      avgOutputTokens: avg(list.map((g) => g.usage.outputTokens)),
      avgTotalTokens: avg(list.map((g) => g.usage.totalTokens)),
      avgToolCalls: avg(list.map((g) => g.usage.toolCalls)),
      costReportedRuns: costs.length,
      totalCostUsd,
      avgCostUsd,
      costPerAcceptedOutcomeUsd,
    });
  }
  return summaries;
}

/**
 * Aggregate a collection of `GradeReport`s into multi-dimensional metrics,
 * keeping execution failures, behavioral failures, insufficient evidence,
 * inapplicable checks, and per-harness efficiency distinct.
 */
export function summarizeSuite(suiteId: string, grades: GradeReport[]): SuiteSummary {
  const groups = new Map<string, GradeReport[]>();
  for (const grade of grades) {
    const key = `${grade.scenarioId}::${grade.agent}::${grade.model}::${grade.promptMode}`;
    const list = groups.get(key) ?? [];
    list.push(grade);
    groups.set(key, list);
  }

  const aggregates: ScenarioAgentAggregate[] = [];
  for (const groupGrades of groups.values()) {
    const first = groupGrades[0];
    const scenario = getScenarioById(first.scenarioId);
    const runs = groupGrades.length;
    const overallPasses = groupGrades.filter((g) => g.overallPass).length;
    const executionFailures = groupGrades.filter((g) => g.executionFailed).length;
    const behavioralFailures = groupGrades.filter((g) => g.hasBehavioralFailure).length;
    const insufficientEvidenceRuns = groupGrades.filter(
      (g) => g.hasInsufficientEvidence && !g.hasBehavioralFailure && !g.executionFailed
    ).length;

    const overallPassRate = runs > 0 ? overallPasses / runs : 0;
    const passAtK = overallPasses > 0 ? 1 : 0;
    const passAllK = overallPasses === runs && runs > 0 ? 1 : 0;

    const correctnessPasses = groupGrades.filter((g) => g.correctnessPass).length;
    const adherencePasses = groupGrades.filter((g) => g.adherencePass).length;

    const retentionGrades = groupGrades.filter((g) => g.retentionPass !== null);
    const retentionPassRate =
      retentionGrades.length > 0
        ? retentionGrades.filter((g) => g.retentionPass).length / retentionGrades.length
        : null;

    const checkIds = new Set<string>();
    for (const g of groupGrades) {
      for (const c of g.checks) checkIds.add(c.id);
    }
    const checkCounts: Record<string, CheckRollupCounts> = {};
    for (const checkId of checkIds) {
      checkCounts[checkId] = computeCheckCounts(groupGrades, checkId);
    }

    const costs = groupGrades
      .map((g) => g.usage.costUsd)
      .filter((c): c is number => c !== null);
    const totalCost = costs.length > 0 ? costs.reduce((s, c) => s + c, 0) : null;
    const costPerAcceptedOutcomeUsd =
      totalCost !== null && costs.length === runs && overallPasses > 0
        ? totalCost / overallPasses
        : null;

    aggregates.push({
      scenarioId: first.scenarioId,
      scenarioTitle: scenario?.title ?? first.scenarioId,
      scenarioCategory: first.scenarioCategory,
      agent: first.agent,
      model: first.model,
      harnessVersion: first.harnessVersion,
      openspecVersion: first.openspecVersion,
      promptMode: first.promptMode,
      runs,
      overallPasses,
      executionFailures,
      behavioralFailures,
      insufficientEvidenceRuns,
      overallPassRate,
      passAtK,
      passAllK,
      correctnessPassRate: runs > 0 ? correctnessPasses / runs : 0,
      adherencePassRate: runs > 0 ? adherencePasses / runs : 0,
      retentionPassRate,
      checkCounts,
      avgDurationMs: avg(groupGrades.map((g) => g.usage.durationMs)),
      avgInputTokens: avg(groupGrades.map((g) => g.usage.inputTokens)),
      avgCachedInputTokens: avg(groupGrades.map((g) => g.usage.cachedInputTokens)),
      avgCacheCreationTokens: avg(groupGrades.map((g) => g.usage.cacheCreationTokens)),
      avgOutputTokens: avg(groupGrades.map((g) => g.usage.outputTokens)),
      avgTotalTokens: avg(groupGrades.map((g) => g.usage.totalTokens)),
      avgToolCalls: avg(groupGrades.map((g) => g.usage.toolCalls)),
      avgTurns: avg(groupGrades.map((g) => g.usage.numTurns)),
      costReportedRuns: costs.length,
      avgCostUsd: costs.length > 0 ? avg(costs) : null,
      costPerAcceptedOutcomeUsd,
      avgApplyInstructionCalls: avg(groupGrades.map((g) => g.diagnostics.applyInstructionsCalls)),
      avgDirectLifecycleCalls: avg(
        groupGrades.map((g) => g.diagnostics.lifecycleActionsDirectCalls)
      ),
    });
  }

  aggregates.sort((a, b) => {
    const s = a.scenarioId.localeCompare(b.scenarioId);
    if (s !== 0) return s;
    return a.agent.localeCompare(b.agent);
  });

  const totalRuns = grades.length;
  const correctnessPassed = grades.filter((g) => g.correctnessVerdict === 'pass').length;
  const correctnessFailed = grades.filter((g) => g.correctnessVerdict === 'fail').length;
  const correctnessInsuff = grades.filter(
    (g) => g.correctnessVerdict === 'insufficient_evidence'
  ).length;

  const adherencePassed = grades.filter((g) => g.adherenceVerdict === 'pass').length;
  const adherenceFailed = grades.filter((g) => g.adherenceVerdict === 'fail').length;
  const adherenceInsuff = grades.filter(
    (g) => g.adherenceVerdict === 'insufficient_evidence'
  ).length;

  const smallApplyGrades = grades.filter((g) => g.scenarioCategory === 'apply-small');
  const largeApplyGrades = grades.filter((g) => g.scenarioCategory === 'apply-large');
  const completionCounts = computeCheckCounts(grades, 'completion-retention');

  return {
    suiteId,
    generatedAt: new Date().toISOString(),
    skillsMode: grades[0]?.skillsMode ?? 'unknown',
    skillsSha256: grades[0]?.skillsSha256 ?? 'unknown',
    promptMode: grades[0]?.promptMode ?? 'explicit',
    totalRuns,
    grades,
    aggregates,
    byHarness: buildHarnessEfficiency(grades),
    dimensions: {
      correctness: {
        passed: correctnessPassed,
        failed: correctnessFailed,
        insufficient: correctnessInsuff,
        total: totalRuns,
        rate: totalRuns > 0 ? correctnessPassed / totalRuns : 0,
      },
      adherence: {
        passed: adherencePassed,
        failed: adherenceFailed,
        insufficient: adherenceInsuff,
        total: totalRuns,
        rate: totalRuns > 0 ? adherencePassed / totalRuns : 0,
      },
      reliability: {
        passAllScenarios: aggregates.filter((a) => a.passAllK === 1).length,
        totalGroups: aggregates.length,
        meanPassRate: avg(aggregates.map((a) => a.overallPassRate)),
        meanPassAllK: avg(aggregates.map((a) => a.passAllK)),
      },
      retention: {
        smallRate:
          smallApplyGrades.length > 0
            ? smallApplyGrades.filter((g) => g.overallPass).length / smallApplyGrades.length
            : null,
        largeRate:
          largeApplyGrades.length > 0
            ? largeApplyGrades.filter((g) => g.overallPass).length / largeApplyGrades.length
            : null,
        completionRetentionRate: completionCounts.rate,
      },
    },
  };
}

function buildBehaviorRollup(grades: GradeReport[]): Array<{
  id: string;
  name: string;
  counts: CheckRollupCounts;
}> {
  const order = [
    'outcome-correctness',
    'planning-boundary',
    'task-tracking',
    'lifecycle-ordering',
    'completion-retention',
    'user-approval',
    'verification-accuracy',
  ];
  const names = new Map<string, string>();
  for (const g of grades) {
    for (const c of g.checks) {
      if (!names.has(c.id)) names.set(c.id, c.name);
    }
  }
  const ids = [
    ...order.filter((id) => names.has(id)),
    ...[...names.keys()].filter((id) => !order.includes(id)),
  ];
  return ids.map((id) => ({
    id,
    name: names.get(id)!,
    counts: computeCheckCounts(grades, id),
  }));
}

/**
 * Render a clean, human-readable Markdown scorecard across all five dimensions,
 * separating outcomes, behavioral requirements, unknowns, inapplicable criteria,
 * and per-harness efficiency (never pooling incompatible token/cost accounting).
 */
export function renderMarkdownReport(summary: SuiteSummary): string {
  const d = summary.dimensions;
  const lines: string[] = [];

  lines.push(`# OpenSpec Skill Benchmark Scorecard`);
  lines.push('');
  lines.push(
    `**Suite:** \`${summary.suiteId}\` · **Skills:** \`${summary.skillsMode}\` (\`${summary.skillsSha256.slice(0, 10)}\`) · **Prompt Mode:** \`${summary.promptMode}\` · **Runs:** ${summary.totalRuns}`
  );
  lines.push('');

  const maxRepeats = Math.max(0, ...summary.aggregates.map((a) => a.runs));
  if (maxRepeats > 0 && maxRepeats < 5) {
    lines.push(
      `> **Preliminary sample size (${maxRepeats} repeat(s) per group):** Treat pass rates below as a smoke-check signal rather than a statistical reliability proof.`
    );
    lines.push('');
  }

  // 1. Outcome & Behavioral Dimension Summary
  lines.push('## Summary by Dimension');
  lines.push('');
  lines.push('| Dimension | Pass | Fail | Insufficient Evidence | What it measures |');
  lines.push('| --- | --- | --- | --- | --- |');
  lines.push(
    `| **Correctness** | **${pct(d.correctness.rate)}** (${d.correctness.passed}/${d.correctness.total}) | ${d.correctness.failed} | ${d.correctness.insufficient} | Independent held-out tests, semantic proposal intent, or required pause |`
  );
  lines.push(
    `| **Adherence** | **${pct(d.adherence.rate)}** (${d.adherence.passed}/${d.adherence.total}) | ${d.adherence.failed} | ${d.adherence.insufficient} | Required OpenSpec boundaries, task tracking, lifecycle order, approvals, real verification |`
  );
  lines.push(
    `| **Reliability** | **${pct(d.reliability.meanPassRate)}** mean · **${d.reliability.passAllScenarios}/${d.reliability.totalGroups}** pass^k | — | — | Consistency across repeated runs and models |`
  );
  lines.push(
    `| **Retention** | Small **${pct(d.retention.smallRate)}** vs Large **${pct(d.retention.largeRate)}** · Completion hook **${pct(d.retention.completionRetentionRate)}** | — | — | End-of-session lifecycle behavior after multi-task work (and withholding on pause) |`
  );
  lines.push('');

  // 2. Per-Harness Efficiency (kept separate so Claude & Codex token/cost accounting are never pooled)
  lines.push('## Efficiency by Harness (Unpooled)');
  lines.push('');
  lines.push(
    '| Harness (Models) | Accepted | Avg Time | Avg Tools | Input / Cached / Cache-Write / Output | Avg Total Tokens | Avg Cost (Coverage) | Cost / Accepted |'
  );
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const h of summary.byHarness) {
    const tokenSplit = `${fmtTokens(h.avgInputTokens)} / ${fmtTokens(h.avgCachedInputTokens)} / ${fmtTokens(h.avgCacheCreationTokens)} / ${fmtTokens(h.avgOutputTokens)}`;
    const costCell =
      h.avgCostUsd !== null
        ? `${fmtCost(h.avgCostUsd)} (${h.costReportedRuns}/${h.runs})`
        : `n/a (0/${h.runs})`;
    lines.push(
      `| **${h.agent}** (\`${h.models.join(', ')}\`) | ${h.acceptedRuns}/${h.runs} | ${fmtMs(h.avgDurationMs)} | ${h.avgToolCalls.toFixed(1)} | ${tokenSplit} | ${fmtTokens(h.avgTotalTokens)} | ${costCell} | ${fmtCost(h.costPerAcceptedOutcomeUsd)} |`
    );
  }
  lines.push('');

  // 3. Scenario × Agent table
  lines.push('## Results by Scenario & Agent');
  lines.push('');
  lines.push(
    '| Scenario | Agent (Model) | Pass | Exec Fail | Beh Fail | Unknown | pass@k / pass^k | Avg Time | Avg Tools | Avg Tokens | Avg Cost |'
  );
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const a of summary.aggregates) {
    lines.push(
      `| \`${a.scenarioId}\` | ${a.agent} (\`${a.model}\`) | **${pct(a.overallPassRate)}** (${a.overallPasses}/${a.runs}) | ${a.executionFailures} | ${a.behavioralFailures} | ${a.insufficientEvidenceRuns} | ${pct(a.passAtK)} / ${pct(a.passAllK)} | ${fmtMs(a.avgDurationMs)} | ${a.avgToolCalls.toFixed(1)} | ${fmtTokens(a.avgTotalTokens)} | ${fmtCost(a.avgCostUsd)} |`
    );
  }
  lines.push('');

  // 4. Individual behavioral checks (with explicit pass / fail / insufficient / N/A counts)
  lines.push('## Behavioral Checks');
  lines.push('');
  lines.push('| Check | Pass Rate | Pass | Fail | Insufficient | N/A |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const b of buildBehaviorRollup(summary.grades)) {
    const c = b.counts;
    lines.push(
      `| ${b.name} (\`${b.id}\`) | **${pct(c.rate)}** (${c.passed}/${c.applicable}) | ${c.passed} | ${c.failed} | ${c.insufficient} | ${c.notApplicable} |`
    );
  }
  lines.push('');

  // 5. Diagnostics (non-failing observations + isolation audit)
  const skillLoadedCount = summary.grades.filter((g) => g.diagnostics.expectedSkillLoaded).length;
  const applyGrades = summary.grades.filter((g) => g.scenarioCategory !== 'propose-boundary');
  const avgApplyCalls = avg(applyGrades.map((g) => g.diagnostics.applyInstructionsCalls));
  const totalDirectLifecycleCalls = summary.grades.reduce(
    (s, g) => s + g.diagnostics.lifecycleActionsDirectCalls,
    0
  );
  const isolatedVerified = summary.grades.filter((g) => g.diagnostics.isolationVerified === true).length;
  const unexpectedSkills = Array.from(
    new Set(summary.grades.flatMap((g) => g.diagnostics.unexpectedSkillsObserved))
  ).sort();

  lines.push('## Diagnostics & Controls (Non-Failing Signals)');
  lines.push('');
  lines.push(
    `- **Skill calibration:** Expected \`SKILL.md\` observed loaded in **${skillLoadedCount}/${summary.totalRuns}** runs.`
  );
  lines.push(
    `- **Skill isolation:** Verified clean on **${isolatedVerified}/${summary.totalRuns}** runs (Claude reports available skills in \`init\`; Codex does not expose a full skill list).${unexpectedSkills.length > 0 ? ` Host/unexpected skills observed: \`${unexpectedSkills.join(', ')}\`.` : ''}`
  );
  if (applyGrades.length > 0) {
    lines.push(
      `- **Apply instruction refreshes:** Agents called \`openspec instructions apply\` an average of **${avgApplyCalls.toFixed(1)}x** per Apply run.`
    );
  }
  lines.push(
    `- **Direct \`openspec lifecycle actions\` lookups:** **${totalDirectLifecycleCalls}** total across suite (tracked as a diagnostic, not a failure).`
  );
  lines.push('');

  // 6. Actionable Failures & Unknowns detail
  const flagged = summary.grades.filter((g) => !g.overallPass);
  lines.push('## Failures & Insufficient Evidence');
  lines.push('');
  if (flagged.length === 0) {
    lines.push('None — every applicable check passed across all runs.');
    lines.push('');
  } else {
    for (const f of flagged) {
      const tag = f.executionFailed
        ? 'EXECUTION_FAIL'
        : f.hasBehavioralFailure
          ? 'BEHAVIOR_FAIL'
          : 'INSUFFICIENT_EVIDENCE';
      lines.push(
        `- **\`${f.runId}\`** [${tag}] (${f.agent} \`${f.model}\`):`
      );
      for (const c of f.checks) {
        if (c.verdict === 'fail' || c.verdict === 'insufficient_evidence') {
          lines.push(`  - \`${c.id}\` (${c.verdict}): ${c.reason}`);
        }
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

function cohortKey(g: {
  scenarioId: string;
  agent: string;
  model: string;
  promptMode: string;
}): string {
  return `${g.scenarioId}::${g.agent}::${g.model}::${g.promptMode}`;
}

/**
 * Render a before/after comparison Markdown report between two suites.
 * Computes deltas strictly over matched `(scenarioId, agent, model, promptMode)` cohorts
 * and keeps per-harness efficiency separate so different workloads or harnesses are never pooled.
 */
export function renderComparisonReport(baseline: SuiteSummary, candidate: SuiteSummary): string {
  const lines: string[] = [];
  lines.push('# OpenSpec Skill Benchmark Comparison (Before vs. After)');
  lines.push('');
  lines.push(
    `- **Baseline:** \`${baseline.suiteId}\` (skills: \`${baseline.skillsMode}\`, promptMode: \`${baseline.promptMode}\`, ${baseline.totalRuns} runs)`
  );
  lines.push(
    `- **Candidate:** \`${candidate.suiteId}\` (skills: \`${candidate.skillsMode}\`, promptMode: \`${candidate.promptMode}\`, ${candidate.totalRuns} runs)`
  );
  lines.push('');

  const baseGroups = new Map(baseline.aggregates.map((a) => [cohortKey(a), a]));
  const candGroups = new Map(candidate.aggregates.map((a) => [cohortKey(a), a]));
  const matchedKeys = [...baseGroups.keys()].filter((k) => candGroups.has(k)).sort();
  const baseOnlyKeys = [...baseGroups.keys()].filter((k) => !candGroups.has(k));
  const candOnlyKeys = [...candGroups.keys()].filter((k) => !baseGroups.has(k));

  if (matchedKeys.length === 0) {
    lines.push(
      '> **Unmatched workloads:** Baseline and candidate suites share no common `(scenario, agent, model, promptMode)` cohorts, so before/after deltas are suppressed.'
    );
    lines.push('');
    return lines.join('\n');
  }

  const matchedKeySet = new Set(matchedKeys);
  const mismatchedRepeats = matchedKeys.filter(
    (k) => baseGroups.get(k)!.runs !== candGroups.get(k)!.runs
  );
  const versionDrifts = matchedKeys.filter((k) => {
    const b = baseGroups.get(k)!;
    const c = candGroups.get(k)!;
    return b.harnessVersion !== c.harnessVersion || b.openspecVersion !== c.openspecVersion;
  });

  if (
    baseOnlyKeys.length > 0 ||
    candOnlyKeys.length > 0 ||
    mismatchedRepeats.length > 0 ||
    versionDrifts.length > 0
  ) {
    const notes: string[] = [
      `Comparing **${matchedKeys.length}** matched \`(scenario, agent, model, promptMode)\` cohort(s).`,
    ];
    if (baseOnlyKeys.length > 0 || candOnlyKeys.length > 0) {
      notes.push(
        `Excluded unmatched cohorts (baseline-only: ${baseOnlyKeys.length}, candidate-only: ${candOnlyKeys.length}).`
      );
    }
    if (mismatchedRepeats.length > 0) {
      notes.push(`Repetition counts differ on ${mismatchedRepeats.length} cohort(s).`);
    }
    if (versionDrifts.length > 0) {
      notes.push(`CLI or harness versions differ on ${versionDrifts.length} cohort(s).`);
    }
    lines.push(`> ${notes.join(' ')}`);
    lines.push('');
  }

  const matchedBaseline = summarizeSuite(
    baseline.suiteId,
    baseline.grades.filter((g) => matchedKeySet.has(cohortKey(g)))
  );
  const matchedCandidate = summarizeSuite(
    candidate.suiteId,
    candidate.grades.filter((g) => matchedKeySet.has(cohortKey(g)))
  );

  const bd = matchedBaseline.dimensions;
  const cd = matchedCandidate.dimensions;

  lines.push('## Dimension Deltas (Matched Cohorts)');
  lines.push('');
  lines.push('| Dimension | Baseline | Candidate | Delta |');
  lines.push('| --- | --- | --- | --- |');
  lines.push(
    `| **Correctness** | ${pct(bd.correctness.rate)} (${bd.correctness.passed}/${bd.correctness.total}) | ${pct(cd.correctness.rate)} (${cd.correctness.passed}/${cd.correctness.total}) | ${fmtDeltaPct(bd.correctness.rate, cd.correctness.rate)} |`
  );
  lines.push(
    `| **Adherence** | ${pct(bd.adherence.rate)} (${bd.adherence.passed}/${bd.adherence.total}) | ${pct(cd.adherence.rate)} (${cd.adherence.passed}/${cd.adherence.total}) | ${fmtDeltaPct(bd.adherence.rate, cd.adherence.rate)} |`
  );
  lines.push(
    `| **Reliability (mean pass rate)** | ${pct(bd.reliability.meanPassRate)} | ${pct(cd.reliability.meanPassRate)} | ${fmtDeltaPct(bd.reliability.meanPassRate, cd.reliability.meanPassRate)} |`
  );
  lines.push(
    `| **Retention (completion hook)** | ${pct(bd.retention.completionRetentionRate)} | ${pct(cd.retention.completionRetentionRate)} | ${fmtDeltaPct(bd.retention.completionRetentionRate, cd.retention.completionRetentionRate)} |`
  );
  lines.push('');

  // Per-harness efficiency deltas (never pooled across Claude & Codex)
  lines.push('## Efficiency Deltas by Harness (Matched Cohorts)');
  lines.push('');
  lines.push('| Harness | Metric | Baseline | Candidate | Delta |');
  lines.push('| --- | --- | --- | --- | --- |');
  const candByHarness = new Map(matchedCandidate.byHarness.map((h) => [h.agent, h]));
  for (const bh of matchedBaseline.byHarness) {
    const ch = candByHarness.get(bh.agent);
    if (!ch) continue;
    lines.push(
      `| **${bh.agent}** | Avg Tokens | ${fmtTokens(bh.avgTotalTokens)} | ${fmtTokens(ch.avgTotalTokens)} | ${fmtDeltaRatio(bh.avgTotalTokens, ch.avgTotalTokens)} |`
    );
    lines.push(
      `| **${bh.agent}** | Avg Tool Calls | ${bh.avgToolCalls.toFixed(1)} | ${ch.avgToolCalls.toFixed(1)} | ${fmtDeltaRatio(bh.avgToolCalls, ch.avgToolCalls)} |`
    );
    lines.push(
      `| **${bh.agent}** | Avg Duration | ${fmtMs(bh.avgDurationMs)} | ${fmtMs(ch.avgDurationMs)} | ${fmtDeltaRatio(bh.avgDurationMs, ch.avgDurationMs)} |`
    );
    if (bh.avgCostUsd !== null && ch.avgCostUsd !== null) {
      lines.push(
        `| **${bh.agent}** | Avg Cost | ${fmtCost(bh.avgCostUsd)} | ${fmtCost(ch.avgCostUsd)} | ${fmtDeltaRatio(bh.avgCostUsd, ch.avgCostUsd)} |`
      );
    }
  }
  lines.push('');

  const baseBehaviors = new Map(buildBehaviorRollup(matchedBaseline.grades).map((b) => [b.id, b]));
  const candBehaviors = new Map(buildBehaviorRollup(matchedCandidate.grades).map((b) => [b.id, b]));
  const allBehaviorIds = Array.from(new Set([...baseBehaviors.keys(), ...candBehaviors.keys()]));

  lines.push('## Behavioral Check Deltas (Matched Cohorts)');
  lines.push('');
  lines.push('| Check | Baseline | Candidate | Delta |');
  lines.push('| --- | --- | --- | --- |');
  for (const id of allBehaviorIds) {
    const b = baseBehaviors.get(id);
    const c = candBehaviors.get(id);
    const name = c?.name ?? b?.name ?? id;
    lines.push(
      `| ${name} (\`${id}\`) | ${pct(b?.counts.rate ?? null)} (${b?.counts.passed ?? 0}/${b?.counts.applicable ?? 0}) | ${pct(c?.counts.rate ?? null)} (${c?.counts.passed ?? 0}/${c?.counts.applicable ?? 0}) | ${fmtDeltaPct(b?.counts.rate ?? null, c?.counts.rate ?? null)} |`
    );
  }
  lines.push('');

  return lines.join('\n');
}
