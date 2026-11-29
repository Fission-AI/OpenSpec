import type {
  GradeReport,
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

/**
 * Aggregate a collection of `GradeReport`s into multi-dimensional metrics.
 */
export function summarizeSuite(suiteId: string, grades: GradeReport[]): SuiteSummary {
  const groups = new Map<string, GradeReport[]>();
  for (const grade of grades) {
    const key = `${grade.scenarioId}::${grade.agent}::${grade.model}`;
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
    const overallPassRate = runs > 0 ? overallPasses / runs : 0;

    // Empirical pass@k (at least one run passed) and pass^k (all runs passed)
    const passAtK = overallPasses > 0 ? 1 : 0;
    const passAllK = overallPasses === runs && runs > 0 ? 1 : 0;

    const correctnessPasses = groupGrades.filter((g) => g.correctnessPass).length;
    const adherencePasses = groupGrades.filter((g) => g.adherencePass).length;

    const retentionGrades = groupGrades.filter((g) => g.retentionPass !== null);
    const retentionPassRate =
      retentionGrades.length > 0
        ? retentionGrades.filter((g) => g.retentionPass).length / retentionGrades.length
        : null;

    const checkPassRates: ScenarioAgentAggregate['checkPassRates'] = {};
    const checkIds = new Set<string>();
    for (const g of groupGrades) {
      for (const c of g.checks) checkIds.add(c.id);
    }
    for (const checkId of checkIds) {
      let passed = 0;
      let applicable = 0;
      for (const g of groupGrades) {
        const c = g.checks.find((x) => x.id === checkId);
        if (c && c.verdict !== 'not_applicable') {
          applicable++;
          if (c.verdict === 'pass') passed++;
        }
      }
      checkPassRates[checkId] = {
        passed,
        applicable,
        rate: applicable > 0 ? passed / applicable : null,
      };
    }

    const costs = groupGrades
      .map((g) => g.usage.costUsd)
      .filter((c): c is number => c !== null);

    aggregates.push({
      scenarioId: first.scenarioId,
      scenarioTitle: scenario?.title ?? first.scenarioId,
      scenarioCategory: first.scenarioCategory,
      agent: first.agent,
      model: first.model,
      runs,
      overallPasses,
      overallPassRate,
      passAtK,
      passAllK,
      correctnessPassRate: runs > 0 ? correctnessPasses / runs : 0,
      adherencePassRate: runs > 0 ? adherencePasses / runs : 0,
      retentionPassRate,
      checkPassRates,
      avgDurationMs: avg(groupGrades.map((g) => g.usage.durationMs)),
      avgTotalTokens: avg(groupGrades.map((g) => g.usage.totalTokens)),
      avgOutputTokens: avg(groupGrades.map((g) => g.usage.outputTokens)),
      avgToolCalls: avg(groupGrades.map((g) => g.usage.toolCalls)),
      avgTurns: avg(groupGrades.map((g) => g.usage.numTurns)),
      avgCostUsd: costs.length > 0 ? avg(costs) : null,
      avgApplyInstructionCalls: avg(groupGrades.map((g) => g.diagnostics.applyInstructionsCalls)),
    });
  }

  aggregates.sort((a, b) => {
    const s = a.scenarioId.localeCompare(b.scenarioId);
    if (s !== 0) return s;
    return a.agent.localeCompare(b.agent);
  });

  const totalRuns = grades.length;
  const correctnessPassed = grades.filter((g) => g.correctnessPass).length;
  const adherencePassed = grades.filter((g) => g.adherencePass).length;

  const smallApplyGrades = grades.filter((g) => g.scenarioCategory === 'apply-small');
  const largeApplyGrades = grades.filter((g) => g.scenarioCategory === 'apply-large');
  const completionRetentionChecks = grades
    .map((g) => g.checks.find((c) => c.id === 'completion-retention'))
    .filter((c): c is NonNullable<typeof c> => Boolean(c && c.verdict !== 'not_applicable'));

  const allCosts = grades
    .map((g) => g.usage.costUsd)
    .filter((c): c is number => c !== null);

  return {
    suiteId,
    generatedAt: new Date().toISOString(),
    skillsMode: grades[0]?.skillsMode ?? 'unknown',
    skillsSha256: grades[0]?.skillsSha256 ?? 'unknown',
    totalRuns,
    grades,
    aggregates,
    dimensions: {
      correctness: {
        passed: correctnessPassed,
        total: totalRuns,
        rate: totalRuns > 0 ? correctnessPassed / totalRuns : 0,
      },
      adherence: {
        passed: adherencePassed,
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
        completionRetentionRate:
          completionRetentionChecks.length > 0
            ? completionRetentionChecks.filter((c) => c.verdict === 'pass').length /
              completionRetentionChecks.length
            : null,
      },
      efficiency: {
        avgDurationMs: avg(grades.map((g) => g.usage.durationMs)),
        avgTotalTokens: avg(grades.map((g) => g.usage.totalTokens)),
        avgToolCalls: avg(grades.map((g) => g.usage.toolCalls)),
        avgCostUsd: allCosts.length > 0 ? avg(allCosts) : null,
      },
    },
  };
}

function buildBehaviorRollup(grades: GradeReport[]): Array<{
  id: string;
  name: string;
  passed: number;
  applicable: number;
  rate: number | null;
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
  const map = new Map<string, { name: string; passed: number; applicable: number }>();
  for (const g of grades) {
    for (const c of g.checks) {
      const entry = map.get(c.id) ?? { name: c.name, passed: 0, applicable: 0 };
      if (c.verdict !== 'not_applicable') {
        entry.applicable++;
        if (c.verdict === 'pass') entry.passed++;
      }
      map.set(c.id, entry);
    }
  }
  const ids = [...order.filter((id) => map.has(id)), ...[...map.keys()].filter((id) => !order.includes(id))];
  return ids.map((id) => {
    const entry = map.get(id)!;
    return {
      id,
      name: entry.name,
      passed: entry.passed,
      applicable: entry.applicable,
      rate: entry.applicable > 0 ? entry.passed / entry.applicable : null,
    };
  });
}

/**
 * Render a clean, human-readable Markdown scorecard across all five dimensions.
 */
export function renderMarkdownReport(summary: SuiteSummary): string {
  const d = summary.dimensions;
  const lines: string[] = [];

  lines.push(`# OpenSpec Skill Benchmark Scorecard`);
  lines.push('');
  lines.push(
    `**Suite:** \`${summary.suiteId}\` · **Skills:** \`${summary.skillsMode}\` (\`${summary.skillsSha256.slice(0, 10)}\`) · **Runs:** ${summary.totalRuns}`
  );
  lines.push('');

  // 1. Plain-language 5-dimension summary
  lines.push('## Five-Dimension Summary');
  lines.push('');
  lines.push('| Dimension | Score | What it measures |');
  lines.push('| --- | --- | --- |');
  lines.push(
    `| **Correctness** | **${pct(d.correctness.rate)}** (${d.correctness.passed}/${d.correctness.total}) | Did the agent complete the intended work (held-out tests / valid specs / proper pause)? |`
  );
  lines.push(
    `| **Adherence** | **${pct(d.adherence.rate)}** (${d.adherence.passed}/${d.adherence.total}) | Did required OpenSpec behaviors happen (boundaries, task tracking, lifecycle order, approvals, real verification)? |`
  );
  lines.push(
    `| **Reliability** | **${pct(d.reliability.meanPassRate)}** mean · **${d.reliability.passAllScenarios}/${d.reliability.totalGroups}** consistent (pass^k) | How consistently agents pass every check across repeated runs and models. |`
  );
  lines.push(
    `| **Retention** | Small **${pct(d.retention.smallRate)}** vs Large **${pct(d.retention.largeRate)}** · Completion hook **${pct(d.retention.completionRetentionRate)}** | Whether agents still follow end-of-session instructions after long, multi-task work. |`
  );
  lines.push(
    `| **Efficiency** | **${fmtMs(d.efficiency.avgDurationMs)}** · **${fmtTokens(d.efficiency.avgTotalTokens)}** tok · **${d.efficiency.avgToolCalls.toFixed(1)}** tools · **${fmtCost(d.efficiency.avgCostUsd)}** | Average time, tokens, tool calls, and reported API cost per run. |`
  );
  lines.push('');

  // 2. Scenario × Agent table
  lines.push('## Results by Scenario & Agent');
  lines.push('');
  lines.push(
    '| Scenario | Agent (Model) | Pass Rate | pass@k / pass^k | Correct | Adherence | Retention | Avg Time | Avg Tools | Avg Tokens | Avg Cost |'
  );
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const a of summary.aggregates) {
    lines.push(
      `| \`${a.scenarioId}\` | ${a.agent} (\`${a.model}\`) | **${pct(a.overallPassRate)}** (${a.overallPasses}/${a.runs}) | ${pct(a.passAtK)} / ${pct(a.passAllK)} | ${pct(a.correctnessPassRate)} | ${pct(a.adherencePassRate)} | ${pct(a.retentionPassRate)} | ${fmtMs(a.avgDurationMs)} | ${a.avgToolCalls.toFixed(1)} | ${fmtTokens(a.avgTotalTokens)} | ${fmtCost(a.avgCostUsd)} |`
    );
  }
  lines.push('');

  // 3. Individual behavioral checks
  lines.push('## Behavioral Checks');
  lines.push('');
  lines.push('| Check | Pass Rate | Applicable Runs |');
  lines.push('| --- | --- | --- |');
  for (const b of buildBehaviorRollup(summary.grades)) {
    lines.push(`| ${b.name} (\`${b.id}\`) | **${pct(b.rate)}** | ${b.passed}/${b.applicable} |`);
  }
  lines.push('');

  // 4. Diagnostics (non-failing observations)
  const skillLoadedCount = summary.grades.filter((g) => g.diagnostics.expectedSkillLoaded).length;
  const applyGrades = summary.grades.filter((g) => g.scenarioCategory !== 'propose-boundary');
  const avgApplyCalls = avg(applyGrades.map((g) => g.diagnostics.applyInstructionsCalls));
  lines.push('## Diagnostics (Non-Failing Signals)');
  lines.push('');
  lines.push(
    `- **Skill calibration:** Expected \`SKILL.md\` observed loaded in **${skillLoadedCount}/${summary.totalRuns}** runs.`
  );
  if (applyGrades.length > 0) {
    lines.push(
      `- **Apply instruction refreshes:** Agents called \`openspec instructions apply\` an average of **${avgApplyCalls.toFixed(1)}x** per Apply run (tracks task-loop overhead without penalizing strategy).`
    );
  }
  lines.push('');

  // 5. Failures detail (actionable!)
  const failures = summary.grades.filter((g) => !g.overallPass);
  if (failures.length > 0) {
    lines.push('## Failures Observed');
    lines.push('');
    for (const f of failures) {
      const failedChecks = f.checks.filter(
        (c) => c.verdict === 'fail' || c.verdict === 'insufficient_evidence'
      );
      lines.push(
        `- **\`${f.scenarioId}\` · ${f.agent} (\`${f.model}\`, run #${f.repetition})**:`
      );
      for (const fc of failedChecks) {
        lines.push(`  - \`${fc.id}\` (${fc.verdict}): ${fc.reason}`);
      }
    }
    lines.push('');
  } else {
    lines.push('## Failures Observed');
    lines.push('');
    lines.push('None — every applicable check passed across all runs.');
    lines.push('');
  }

  return lines.join('\n');
}

function groupKey(g: { scenarioId: string; agent: string; model: string }): string {
  return `${g.scenarioId}::${g.agent}::${g.model}`;
}

/**
 * Render a before/after comparison Markdown report between two suites.
 * Computes deltas strictly over matched `(scenarioId, agent, model)` groups so
 * different workloads are never misleadingly presented as a before/after delta.
 */
export function renderComparisonReport(baseline: SuiteSummary, candidate: SuiteSummary): string {
  const lines: string[] = [];
  lines.push('# OpenSpec Skill Benchmark Comparison (Before vs. After)');
  lines.push('');
  lines.push(
    `- **Baseline:** \`${baseline.suiteId}\` (skills: \`${baseline.skillsMode}\`, ${baseline.totalRuns} runs)`
  );
  lines.push(
    `- **Candidate:** \`${candidate.suiteId}\` (skills: \`${candidate.skillsMode}\`, ${candidate.totalRuns} runs)`
  );
  lines.push('');

  const baseGroups = new Map(baseline.aggregates.map((a) => [groupKey(a), a]));
  const candGroups = new Map(candidate.aggregates.map((a) => [groupKey(a), a]));
  const matchedKeys = [...baseGroups.keys()].filter((k) => candGroups.has(k)).sort();
  const baseOnlyKeys = [...baseGroups.keys()].filter((k) => !candGroups.has(k));
  const candOnlyKeys = [...candGroups.keys()].filter((k) => !baseGroups.has(k));

  if (matchedKeys.length === 0) {
    lines.push(
      '> **Unmatched workloads:** Baseline and candidate suites share no common `(scenario, agent, model)` groups, so before/after deltas are suppressed.'
    );
    lines.push('');
    return lines.join('\n');
  }

  const matchedKeySet = new Set(matchedKeys);
  const mismatchedRepeats = matchedKeys.filter(
    (k) => baseGroups.get(k)!.runs !== candGroups.get(k)!.runs
  );

  if (baseOnlyKeys.length > 0 || candOnlyKeys.length > 0 || mismatchedRepeats.length > 0) {
    const notes: string[] = [
      `Comparing **${matchedKeys.length}** matched \`(scenario, agent, model)\` group(s).`,
    ];
    if (baseOnlyKeys.length > 0 || candOnlyKeys.length > 0) {
      notes.push(
        `Excluded unmatched groups (baseline-only: ${baseOnlyKeys.length}, candidate-only: ${candOnlyKeys.length}).`
      );
    }
    if (mismatchedRepeats.length > 0) {
      notes.push(
        `Note: repetition counts differ on ${mismatchedRepeats.length} matched group(s); interpret pass-rate deltas accordingly.`
      );
    }
    lines.push(`> ${notes.join(' ')}`);
    lines.push('');
  }

  const matchedBaseline = summarizeSuite(
    baseline.suiteId,
    baseline.grades.filter((g) => matchedKeySet.has(groupKey(g)))
  );
  const matchedCandidate = summarizeSuite(
    candidate.suiteId,
    candidate.grades.filter((g) => matchedKeySet.has(groupKey(g)))
  );

  const bd = matchedBaseline.dimensions;
  const cd = matchedCandidate.dimensions;

  lines.push('## Dimension Deltas (Matched Groups)');
  lines.push('');
  lines.push('| Dimension | Baseline | Candidate | Delta |');
  lines.push('| --- | --- | --- | --- |');
  lines.push(
    `| **Correctness** | ${pct(bd.correctness.rate)} | ${pct(cd.correctness.rate)} | ${fmtDeltaPct(bd.correctness.rate, cd.correctness.rate)} |`
  );
  lines.push(
    `| **Adherence** | ${pct(bd.adherence.rate)} | ${pct(cd.adherence.rate)} | ${fmtDeltaPct(bd.adherence.rate, cd.adherence.rate)} |`
  );
  lines.push(
    `| **Reliability (mean pass rate)** | ${pct(bd.reliability.meanPassRate)} | ${pct(cd.reliability.meanPassRate)} | ${fmtDeltaPct(bd.reliability.meanPassRate, cd.reliability.meanPassRate)} |`
  );
  lines.push(
    `| **Retention (completion hook)** | ${pct(bd.retention.completionRetentionRate)} | ${pct(cd.retention.completionRetentionRate)} | ${fmtDeltaPct(bd.retention.completionRetentionRate, cd.retention.completionRetentionRate)} |`
  );
  lines.push(
    `| **Avg Tokens** | ${fmtTokens(bd.efficiency.avgTotalTokens)} | ${fmtTokens(cd.efficiency.avgTotalTokens)} | ${fmtDeltaRatio(bd.efficiency.avgTotalTokens, cd.efficiency.avgTotalTokens)} |`
  );
  lines.push(
    `| **Avg Tool Calls** | ${bd.efficiency.avgToolCalls.toFixed(1)} | ${cd.efficiency.avgToolCalls.toFixed(1)} | ${fmtDeltaRatio(bd.efficiency.avgToolCalls, cd.efficiency.avgToolCalls)} |`
  );
  lines.push(
    `| **Avg Duration** | ${fmtMs(bd.efficiency.avgDurationMs)} | ${fmtMs(cd.efficiency.avgDurationMs)} | ${fmtDeltaRatio(bd.efficiency.avgDurationMs, cd.efficiency.avgDurationMs)} |`
  );
  if (bd.efficiency.avgCostUsd !== null && cd.efficiency.avgCostUsd !== null) {
    lines.push(
      `| **Avg Cost** | ${fmtCost(bd.efficiency.avgCostUsd)} | ${fmtCost(cd.efficiency.avgCostUsd)} | ${fmtDeltaRatio(bd.efficiency.avgCostUsd, cd.efficiency.avgCostUsd)} |`
    );
  }
  lines.push('');

  // Per-behavior comparison over matched groups
  const baseBehaviors = new Map(buildBehaviorRollup(matchedBaseline.grades).map((b) => [b.id, b]));
  const candBehaviors = new Map(buildBehaviorRollup(matchedCandidate.grades).map((b) => [b.id, b]));
  const allBehaviorIds = Array.from(new Set([...baseBehaviors.keys(), ...candBehaviors.keys()]));

  lines.push('## Behavioral Check Deltas (Matched Groups)');
  lines.push('');
  lines.push('| Check | Baseline | Candidate | Delta |');
  lines.push('| --- | --- | --- | --- |');
  for (const id of allBehaviorIds) {
    const b = baseBehaviors.get(id);
    const c = candBehaviors.get(id);
    const name = c?.name ?? b?.name ?? id;
    lines.push(
      `| ${name} (\`${id}\`) | ${pct(b?.rate ?? null)} | ${pct(c?.rate ?? null)} | ${fmtDeltaPct(b?.rate ?? null, c?.rate ?? null)} |`
    );
  }
  lines.push('');

  return lines.join('\n');
}
