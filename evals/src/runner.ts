import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  AgentName,
  GradeReport,
  RunManifest,
  RunSnapshot,
  ScenarioDefinition,
  SkillMode,
  SuiteSummary,
} from './types.ts';
import { getScenarioById } from '../scenarios/index.ts';
import { buildIsolatedEnv, runAgent } from './adapters.ts';
import { gradeRun } from './graders.ts';
import { renderMarkdownReport, summarizeSuite } from './report.ts';
import { parseTrace } from './trace-parser.ts';
import {
  captureWorkspaceSnapshot,
  EVALS_ROOT,
  getRepoCommitSha,
  prepareWorkspace,
} from './workspace.ts';

export interface RunSuiteOptions {
  scenarios: ScenarioDefinition[];
  agents: AgentName[];
  repeats: number;
  skillMode: SkillMode;
  claudeModel?: string;
  codexModel?: string;
  timeoutMs: number;
  concurrency: number;
  outDir?: string;
  onProgress?: (message: string) => void;
}

export interface RunSuiteResult {
  suiteDir: string;
  summary: SuiteSummary;
  markdownReport: string;
}

function defaultSuiteId(skillMode: SkillMode): string {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const tag =
    skillMode === 'current' || skillMode === 'none'
      ? skillMode
      : path.basename(path.resolve(skillMode)).replace(/[^a-zA-Z0-9_-]/g, '-');
  return `${ts}-${tag}`;
}

interface SingleJob {
  scenario: ScenarioDefinition;
  agent: AgentName;
  model?: string;
  repetition: number;
  totalRepetitions: number;
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;

  async function loop(): Promise<void> {
    while (true) {
      const current = nextIdx++;
      if (current >= items.length) return;
      results[current] = await worker(items[current]);
    }
  }

  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => loop());
  await Promise.all(workers);
  return results;
}

async function executeSingleJob(
  job: SingleJob,
  suiteId: string,
  suiteDir: string,
  skillMode: SkillMode,
  timeoutMs: number,
  repoCommit: string,
  onProgress?: (message: string) => void
): Promise<GradeReport> {
  const runId = `${job.scenario.id}__${job.agent}__r${job.repetition}`;
  const runDir = path.join(suiteDir, 'runs', runId);
  fs.mkdirSync(runDir, { recursive: true });

  onProgress?.(`[start] ${runId} (model: ${job.model ?? 'default'}, skills: ${skillMode})`);

  const prepared = prepareWorkspace(job.scenario, skillMode);
  try {
    const raw = await runAgent({
      agent: job.agent,
      model: job.model,
      workspaceDir: prepared.workspaceDir,
      shimDir: prepared.shimDir,
      scenario: job.scenario,
      skillMode,
      timeoutMs,
    });

    const parsedTrace = parseTrace(job.agent, raw.rawTrace, raw.durationMs, prepared.workspaceDir);
    const shimEnv = buildIsolatedEnv(prepared.shimDir);
    const snapshot = captureWorkspaceSnapshot(prepared.workspaceDir, job.scenario, shimEnv);

    const manifest: RunManifest = {
      schemaVersion: 1,
      runId,
      suiteId,
      timestamp: new Date().toISOString(),
      repoCommit,
      openspecVersion: prepared.openspecVersion,
      scenarioId: job.scenario.id,
      scenarioCategory: job.scenario.category,
      agent: job.agent,
      requestedModel: job.model ?? null,
      resolvedModel: parsedTrace.model ?? job.model ?? null,
      repetition: job.repetition,
      totalRepetitions: job.totalRepetitions,
      prompt: raw.prompt,
      skills: prepared.skills,
      exitCode: raw.exitCode,
      timedOut: raw.timedOut,
      durationMs: raw.durationMs,
    };

    const grade = gradeRun(job.scenario, manifest, parsedTrace, snapshot);

    // Persist decoupled evidence + derived grade
    fs.writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    fs.writeFileSync(path.join(runDir, 'trace.jsonl'), raw.rawTrace, 'utf8');
    if (raw.stderr.trim().length > 0) {
      fs.writeFileSync(path.join(runDir, 'stderr.log'), raw.stderr, 'utf8');
    }
    fs.writeFileSync(path.join(runDir, 'events.json'), JSON.stringify(parsedTrace, null, 2), 'utf8');
    fs.writeFileSync(path.join(runDir, 'snapshot.json'), JSON.stringify(snapshot, null, 2), 'utf8');
    fs.writeFileSync(path.join(runDir, 'grade.json'), JSON.stringify(grade, null, 2), 'utf8');

    const status = grade.overallPass ? 'PASS' : 'FAIL';
    const failedIds = grade.checks
      .filter((c) => c.verdict === 'fail' || c.verdict === 'insufficient_evidence')
      .map((c) => c.id);
    const detail = failedIds.length > 0 ? ` [${failedIds.join(', ')}]` : '';
    onProgress?.(
      `[${status}] ${runId} (${(raw.durationMs / 1000).toFixed(1)}s, ${parsedTrace.usage.toolCalls} tools)${detail}`
    );

    return grade;
  } finally {
    prepared.cleanup();
  }
}

/**
 * Execute a full benchmark suite across scenarios × agents × repetitions.
 */
export async function runSuite(options: RunSuiteOptions): Promise<RunSuiteResult> {
  const suiteId = options.outDir ? path.basename(options.outDir) : defaultSuiteId(options.skillMode);
  const suiteDir = options.outDir
    ? path.resolve(options.outDir)
    : path.join(EVALS_ROOT, 'results', suiteId);
  fs.mkdirSync(path.join(suiteDir, 'runs'), { recursive: true });

  const repoCommit = getRepoCommitSha();
  const jobs: SingleJob[] = [];
  for (const scenario of options.scenarios) {
    for (const agent of options.agents) {
      const model = agent === 'claude' ? options.claudeModel : options.codexModel;
      for (let repetition = 1; repetition <= options.repeats; repetition++) {
        jobs.push({
          scenario,
          agent,
          model,
          repetition,
          totalRepetitions: options.repeats,
        });
      }
    }
  }

  const grades = await runWithConcurrency(jobs, options.concurrency, (job) =>
    executeSingleJob(
      job,
      suiteId,
      suiteDir,
      options.skillMode,
      options.timeoutMs,
      repoCommit,
      options.onProgress
    )
  );

  const summary = summarizeSuite(suiteId, grades);
  const markdownReport = renderMarkdownReport(summary);

  fs.writeFileSync(path.join(suiteDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  fs.writeFileSync(path.join(suiteDir, 'report.md'), markdownReport, 'utf8');

  return { suiteDir, summary, markdownReport };
}

/**
 * Re-parse saved raw traces and re-grade every run in a previously captured
 * suite directory without invoking any agent.
 */
export function regradeSuite(suiteDirInput: string): RunSuiteResult {
  const suiteDir = path.resolve(suiteDirInput);
  const runsRoot = path.join(suiteDir, 'runs');
  if (!fs.existsSync(runsRoot)) {
    throw new Error(`No runs directory found at ${runsRoot}`);
  }

  const runNames = fs
    .readdirSync(runsRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();

  const grades: GradeReport[] = [];
  let suiteId = path.basename(suiteDir);

  for (const runName of runNames) {
    const runDir = path.join(runsRoot, runName);
    const manifestPath = path.join(runDir, 'manifest.json');
    const tracePath = path.join(runDir, 'trace.jsonl');
    const snapshotPath = path.join(runDir, 'snapshot.json');

    if (!fs.existsSync(manifestPath) || !fs.existsSync(tracePath) || !fs.existsSync(snapshotPath)) {
      continue;
    }

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as RunManifest;
    suiteId = manifest.suiteId || suiteId;
    const scenario = getScenarioById(manifest.scenarioId);
    if (!scenario) {
      throw new Error(`Unknown scenario "${manifest.scenarioId}" in ${manifestPath}`);
    }

    const rawTrace = fs.readFileSync(tracePath, 'utf8');
    const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')) as RunSnapshot;
    const parsedTrace = parseTrace(manifest.agent, rawTrace, manifest.durationMs);
    const grade = gradeRun(scenario, manifest, parsedTrace, snapshot);

    fs.writeFileSync(path.join(runDir, 'events.json'), JSON.stringify(parsedTrace, null, 2), 'utf8');
    fs.writeFileSync(path.join(runDir, 'grade.json'), JSON.stringify(grade, null, 2), 'utf8');
    grades.push(grade);
  }

  const summary = summarizeSuite(suiteId, grades);
  const markdownReport = renderMarkdownReport(summary);

  fs.writeFileSync(path.join(suiteDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  fs.writeFileSync(path.join(suiteDir, 'report.md'), markdownReport, 'utf8');

  return { suiteDir, summary, markdownReport };
}

/**
 * Load an existing `SuiteSummary` from a suite directory (or re-aggregate from `grade.json`).
 */
export function loadSuiteSummary(suiteDirInput: string): SuiteSummary {
  const suiteDir = path.resolve(suiteDirInput);
  const summaryPath = path.join(suiteDir, 'summary.json');
  if (fs.existsSync(summaryPath)) {
    return JSON.parse(fs.readFileSync(summaryPath, 'utf8')) as SuiteSummary;
  }
  return regradeSuite(suiteDir).summary;
}
