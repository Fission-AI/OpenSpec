import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  AgentName,
  GradeReport,
  PromptMode,
  RunManifest,
  RunSnapshot,
  ScenarioDefinition,
  SkillMode,
  SuiteManifest,
  SuiteSummary,
} from './types.ts';
import { getScenarioById } from '../scenarios/index.ts';
import { buildIsolatedEnv, detectHarnessVersion, runAgent } from './adapters.ts';
import { gradeRun } from './graders.ts';
import { renderMarkdownReport, summarizeSuite } from './report.ts';
import { parseTrace } from './trace-parser.ts';
import {
  captureWorkspaceSnapshot,
  EVALS_ROOT,
  getRepoCommitSha,
  persistRunArtifacts,
  prepareWorkspace,
  snapshotSkillsDirectory,
} from './workspace.ts';

export interface RunSuiteOptions {
  scenarios: ScenarioDefinition[];
  agents: AgentName[];
  repeats: number;
  skillMode: SkillMode;
  promptMode?: PromptMode;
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
  const rand = Math.random().toString(36).slice(2, 6);
  const tag =
    skillMode === 'current' || skillMode === 'none'
      ? skillMode
      : path.basename(path.resolve(skillMode)).replace(/[^a-zA-Z0-9_-]/g, '-');
  return `${ts}-${tag}-${rand}`;
}

interface SingleJob {
  runId: string;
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
  let firstError: unknown = null;
  let hasError = false;

  async function loop(): Promise<void> {
    while (!hasError) {
      const current = nextIdx++;
      if (current >= items.length) return;
      try {
        results[current] = await worker(items[current]);
      } catch (err) {
        if (!hasError) {
          hasError = true;
          firstError = err;
        }
        return;
      }
    }
  }

  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => loop());
  await Promise.allSettled(workers);

  if (hasError) {
    throw firstError;
  }
  return results;
}

async function executeSingleJob(
  job: SingleJob,
  suiteId: string,
  suiteDir: string,
  skillMode: SkillMode,
  promptMode: PromptMode,
  timeoutMs: number,
  repoCommit: string,
  onProgress?: (message: string) => void
): Promise<GradeReport> {
  const runId = job.runId;
  const runDir = path.join(suiteDir, 'runs', runId);
  fs.mkdirSync(runDir, { recursive: true });

  onProgress?.(
    `[start] ${runId} (model: ${job.model ?? 'default'}, skills: ${skillMode}, prompt: ${promptMode})`
  );

  const prepared = prepareWorkspace(job.scenario, skillMode);
  try {
    const harnessVersion = detectHarnessVersion(job.agent, prepared.shimDir);
    const raw = await runAgent({
      agent: job.agent,
      model: job.model,
      workspaceDir: prepared.workspaceDir,
      shimDir: prepared.shimDir,
      scenario: job.scenario,
      skillMode,
      promptMode,
      timeoutMs,
    });

    // Persist raw execution evidence immediately before derived parsing/snapshot capture,
    // so trace.jsonl, stderr.log, and manifest.json survive even if snapshot capture throws.
    fs.writeFileSync(path.join(runDir, 'trace.jsonl'), raw.rawTrace, 'utf8');
    if (raw.stderr.trim().length > 0) {
      fs.writeFileSync(path.join(runDir, 'stderr.log'), raw.stderr, 'utf8');
    }

    const manifest: RunManifest = {
      schemaVersion: 2,
      runId,
      suiteId,
      timestamp: new Date().toISOString(),
      repoCommit,
      openspecVersion: prepared.openspecVersion,
      harnessVersion,
      scenarioId: job.scenario.id,
      scenarioCategory: job.scenario.category,
      scenarioSnapshot: job.scenario,
      agent: job.agent,
      requestedModel: job.model ?? null,
      resolvedModel: job.model ?? null,
      repetition: job.repetition,
      totalRepetitions: job.totalRepetitions,
      promptMode,
      prompt: raw.prompt,
      skills: prepared.skills,
      exitCode: raw.exitCode,
      signal: raw.signal,
      timedOut: raw.timedOut,
      durationMs: raw.durationMs,
      workspaceDir: prepared.workspaceDir,
      baselineCommit: prepared.baselineCommit,
    };
    fs.writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

    const parsedTrace = parseTrace(job.agent, raw.rawTrace, raw.durationMs, prepared.workspaceDir);
    if (parsedTrace.model && parsedTrace.model !== manifest.resolvedModel) {
      manifest.resolvedModel = parsedTrace.model;
      fs.writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    }

    const shimEnv = buildIsolatedEnv(prepared.shimDir);
    const snapshot = captureWorkspaceSnapshot(
      prepared.workspaceDir,
      job.scenario,
      shimEnv,
      prepared.baselineCommit,
      prepared.baselineBranches
    );

    const grade = gradeRun(job.scenario, manifest, parsedTrace, snapshot);

    // Persist full resulting artifacts + derived trajectory/snapshot/grade
    persistRunArtifacts(prepared.workspaceDir, snapshot, runDir);
    fs.writeFileSync(path.join(runDir, 'events.json'), JSON.stringify(parsedTrace, null, 2), 'utf8');
    fs.writeFileSync(path.join(runDir, 'snapshot.json'), JSON.stringify(snapshot, null, 2), 'utf8');
    fs.writeFileSync(path.join(runDir, 'grade.json'), JSON.stringify(grade, null, 2), 'utf8');

    const status = grade.overallPass
      ? 'PASS'
      : grade.hasInsufficientEvidence && !grade.hasBehavioralFailure && !grade.executionFailed
        ? 'UNKNOWN'
        : 'FAIL';
    const flaggedIds = grade.checks
      .filter((c) => c.verdict === 'fail' || c.verdict === 'insufficient_evidence')
      .map((c) => `${c.id}:${c.verdict}`);
    const detail = flaggedIds.length > 0 ? ` [${flaggedIds.join(', ')}]` : '';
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
  const promptMode: PromptMode = options.promptMode ?? 'explicit';
  const suiteId = options.outDir ? path.basename(options.outDir) : defaultSuiteId(options.skillMode);
  const suiteDir = options.outDir
    ? path.resolve(options.outDir)
    : path.join(EVALS_ROOT, 'results', suiteId);

  const runsRoot = path.join(suiteDir, 'runs');
  if (fs.existsSync(runsRoot) && fs.readdirSync(runsRoot).length > 0) {
    throw new Error(
      `Output directory already contains prior runs: ${runsRoot}. Choose a fresh --out directory so evidence from different suites is never mixed.`
    );
  }

  const jobs: SingleJob[] = [];
  const seenRunIds = new Set<string>();
  for (const scenario of options.scenarios) {
    for (const agent of options.agents) {
      const model = agent === 'claude' ? options.claudeModel : options.codexModel;
      for (let repetition = 1; repetition <= options.repeats; repetition++) {
        const runId = `${scenario.id}__${agent}__r${repetition}`;
        if (seenRunIds.has(runId)) {
          throw new Error(
            `Duplicate job identity "${runId}" detected (repeated scenario "${scenario.id}" or agent "${agent}").`
          );
        }
        seenRunIds.add(runId);
        jobs.push({
          runId,
          scenario,
          agent,
          model,
          repetition,
          totalRepetitions: options.repeats,
        });
      }
    }
  }

  fs.mkdirSync(runsRoot, { recursive: true });
  const suiteManifest: SuiteManifest = {
    schemaVersion: 2,
    suiteId,
    createdAt: new Date().toISOString(),
    plannedRunIds: jobs.map((j) => j.runId),
  };
  fs.writeFileSync(
    path.join(suiteDir, 'suite-manifest.json'),
    JSON.stringify(suiteManifest, null, 2),
    'utf8'
  );
  snapshotSkillsDirectory(options.skillMode, path.join(suiteDir, 'skills-snapshot'));
  const repoCommit = getRepoCommitSha();

  const grades = await runWithConcurrency(jobs, options.concurrency, (job) =>
    executeSingleJob(
      job,
      suiteId,
      suiteDir,
      options.skillMode,
      promptMode,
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
 * Uses the immutable `scenarioSnapshot` captured in `manifest.json` when present
 * (falling back to the current scenario registry for legacy v1 manifests).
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

  if (runNames.length === 0) {
    throw new Error(`No run directories found under ${runsRoot}`);
  }

  const suiteManifestPath = path.join(suiteDir, 'suite-manifest.json');
  if (fs.existsSync(suiteManifestPath)) {
    const suiteManifest = JSON.parse(fs.readFileSync(suiteManifestPath, 'utf8')) as SuiteManifest;
    const present = new Set(runNames);
    const missingPlanned = (suiteManifest.plannedRunIds ?? []).filter((id) => !present.has(id));
    if (missingPlanned.length > 0) {
      throw new Error(
        `Cannot re-grade incomplete suite: missing ${missingPlanned.length} planned run(s): ${missingPlanned.join(', ')}`
      );
    }
  }

  const incompleteRuns: string[] = [];
  for (const runName of runNames) {
    const runDir = path.join(runsRoot, runName);
    const missing = ['manifest.json', 'trace.jsonl', 'snapshot.json'].filter(
      (f) => !fs.existsSync(path.join(runDir, f))
    );
    if (missing.length > 0) {
      incompleteRuns.push(`${runName} (missing: ${missing.join(', ')})`);
    }
  }
  if (incompleteRuns.length > 0) {
    throw new Error(
      `Cannot re-grade suite with incomplete run evidence: ${incompleteRuns.join('; ')}`
    );
  }

  const grades: GradeReport[] = [];
  let suiteId = path.basename(suiteDir);

  for (const runName of runNames) {
    const runDir = path.join(runsRoot, runName);
    const manifestPath = path.join(runDir, 'manifest.json');
    const tracePath = path.join(runDir, 'trace.jsonl');
    const snapshotPath = path.join(runDir, 'snapshot.json');

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as RunManifest;
    suiteId = manifest.suiteId || suiteId;
    const scenario = manifest.scenarioSnapshot ?? getScenarioById(manifest.scenarioId);
    if (!scenario) {
      throw new Error(`Unknown scenario "${manifest.scenarioId}" in ${manifestPath}`);
    }

    const rawTrace = fs.readFileSync(tracePath, 'utf8');
    const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')) as RunSnapshot;
    const parsedTrace = parseTrace(
      manifest.agent,
      rawTrace,
      manifest.durationMs,
      manifest.workspaceDir
    );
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

export function loadSuiteSummary(suiteDirInput: string): SuiteSummary {
  const suiteDir = path.resolve(suiteDirInput);
  const summaryPath = path.join(suiteDir, 'summary.json');
  if (fs.existsSync(summaryPath)) {
    return JSON.parse(fs.readFileSync(summaryPath, 'utf8')) as SuiteSummary;
  }
  return regradeSuite(suiteDir).summary;
}
