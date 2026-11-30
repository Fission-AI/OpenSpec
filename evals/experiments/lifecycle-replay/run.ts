#!/usr/bin/env node

import { spawn, spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as process from 'node:process';
import { buildIsolatedEnv, detectHarnessVersion } from '../../src/adapters.ts';
import { parseClaudeTrace } from '../../src/trace-parser.ts';
import type { ParsedTrace, UsageMetrics } from '../../src/types.ts';
import { EVALS_ROOT, REPO_ROOT } from '../../src/workspace.ts';
import {
  buildClarificationReply,
  buildStage2Prompt,
  buildTurn1Prompt,
  REPLAY_BASE_COMMIT,
  type ReplayArm,
} from './prompt.ts';

interface ClaudeTurnOptions {
  prompt: string;
  workspaceDir: string;
  env: NodeJS.ProcessEnv;
  model: string;
  permissionMode: 'bypassPermissions' | 'plan';
  resumeSessionId?: string;
  persistSession: boolean;
  timeoutMs: number;
}

interface ClaudeTurnResult {
  prompt: string;
  rawTrace: string;
  stderr: string;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  durationMs: number;
  parsed: ParsedTrace;
}

interface TurnSummary {
  label: string;
  permissionMode: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  sessionId: string | null;
  model: string | null;
  loadedSkills: string[];
  availableSkills: string[];
  usage: UsageMetrics;
}

interface VerificationSummary {
  buildPassed: boolean;
  buildOutput: string;
  existingRegressionPassed: boolean;
  existingRegressionSummary: string;
  newTestFiles: string[];
  newTestsPassed: boolean | null;
  newTestsSummary: string;
}

function runSync(
  bin: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
  timeout = 120_000
): { status: number | null; stdout: string; stderr: string } {
  const res = spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

function gitEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_AUTHOR_NAME: 'OpenSpec Eval',
    GIT_AUTHOR_EMAIL: 'eval@openspec.local',
    GIT_COMMITTER_NAME: 'OpenSpec Eval',
    GIT_COMMITTER_EMAIL: 'eval@openspec.local',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
  };
}

function copyDirRecursive(srcDir: string, destDir: string): void {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(src, dest);
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dest);
    }
  }
}

function sha256(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function collectSkillHashes(skillsDir: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(skillsDir)) return out;
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.md')) {
        out[path.relative(skillsDir, full).replace(/\\/g, '/')] = sha256(fs.readFileSync(full));
      }
    }
  };
  walk(skillsDir);
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

function hasAncestorOpenSpecDir(dirPath: string): boolean {
  let current = path.resolve(dirPath);
  while (true) {
    if (fs.existsSync(path.join(current, 'openspec'))) return true;
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

/**
 * Pick a writable temp root with no ancestor `openspec/` directory so tests like
 * `root-selection.test.ts` are never polluted by a personal `~/openspec` folder
 * when sandboxed TMPDIR lives under `$HOME`.
 */
export function resolveSafeTmpRoot(): string {
  const candidates = [process.platform !== 'win32' ? '/tmp' : null, os.tmpdir()].filter(
    (c): c is string => Boolean(c)
  );
  for (const candidate of candidates) {
    try {
      const resolved = fs.realpathSync(candidate);
      if (hasAncestorOpenSpecDir(resolved)) continue;
      const probe = fs.mkdtempSync(path.join(resolved, 'openspec-tmp-probe-'));
      fs.rmSync(probe, { recursive: true, force: true });
      return resolved;
    } catch {
      // Try next candidate
    }
  }
  return os.tmpdir();
}

/**
 * Concatenate all non-empty assistant text blocks from a Claude stream-json trace.
 * Needed because background subagents (e.g., native plan mode's Explore agent) can
 * trigger a brief follow-up assistant message after the turn's actual questions.
 */
export function extractAllAssistantText(rawTrace: string, fallback = ''): string {
  const blocks: string[] = [];
  for (const line of rawTrace.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj.type === 'assistant' && Array.isArray(obj.message?.content)) {
        for (const block of obj.message.content) {
          if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
            blocks.push(block.text.trim());
          }
        }
      }
    } catch {
      // Ignore non-JSON lines
    }
  }
  return blocks.length > 0 ? blocks.join('\n\n') : fallback;
}

function formatUsd(costUsd: number | null): string {
  return costUsd === null ? 'n/a' : `$${costUsd.toFixed(3)}`;
}

/**
 * Materialize an isolated checkout of OpenSpec at `REPLAY_BASE_COMMIT` (`v2.2.0`),
 * with symmetric context equivalence across native vs. OpenSpec arms.
 */
export function prepareReplayWorkspace(arm: ReplayArm): {
  workspaceDir: string;
  shimDir: string;
  tmpRoot: string;
  baselineCommit: string;
  skillFiles: Record<string, string>;
  skillsSha256: string;
  contextDisclosure: string;
  cleanup: () => void;
} {
  const tmpRoot = resolveSafeTmpRoot();
  const baseTmp = fs.mkdtempSync(path.join(tmpRoot, `openspec-replay-${arm}-`));
  const workspaceDir = path.join(baseTmp, 'repo');
  const shimDir = path.join(baseTmp, 'shim');
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(shimDir, { recursive: true });

  // Export exact pre-implementation commit via git archive
  const archiveRes = spawnSync(
    'sh',
    ['-c', `git archive ${REPLAY_BASE_COMMIT} | tar -x -C "${workspaceDir}"`],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 60_000 }
  );
  if (archiveRes.status !== 0) {
    throw new Error(`git archive ${REPLAY_BASE_COMMIT} failed: ${archiveRes.stderr}`);
  }

  // Symlink node_modules from REPO_ROOT (fast, read-only deps) and compile v2.2.0 dist/
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(workspaceDir, 'node_modules'));
  const buildRes = runSync(process.execPath, ['build.js'], workspaceDir);
  if (buildRes.status !== 0) {
    throw new Error(`Initial build at ${REPLAY_BASE_COMMIT} failed: ${buildRes.stderr || buildRes.stdout}`);
  }

  // Strip non-spec planning history equally from ALL arms so every arm starts from the exact same specs + config context
  for (const dir of ['changes', 'explorations', 'initiatives', 'work']) {
    fs.rmSync(path.join(workspaceDir, 'openspec', dir), { recursive: true, force: true });
  }

  let skillFiles: Record<string, string> = {};
  let skillsSha256 = sha256(arm);
  let contextDisclosure: string;

  if (arm === 'openspec-e2e') {
    fs.mkdirSync(path.join(workspaceDir, 'openspec', 'changes', 'archive'), { recursive: true });
    fs.writeFileSync(path.join(workspaceDir, 'openspec', 'changes', 'archive', '.gitkeep'), '', 'utf8');

    // Install current OpenSpec skills into .claude/skills and .agents/skills
    const repoSkillsDir = path.join(REPO_ROOT, 'skills');
    for (const target of [
      path.join(workspaceDir, '.claude', 'skills'),
      path.join(workspaceDir, '.agents', 'skills'),
    ]) {
      fs.mkdirSync(target, { recursive: true });
      for (const entry of fs.readdirSync(repoSkillsDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          copyDirRecursive(path.join(repoSkillsDir, entry.name), path.join(target, entry.name));
        }
      }
    }
    skillFiles = collectSkillHashes(path.join(workspaceDir, '.claude', 'skills'));
    skillsSha256 = sha256(JSON.stringify(skillFiles));

    // Local openspec CLI shim pointing at the workspace's own v2.2.0 CLI
    const wsBin = path.join(workspaceDir, 'bin', 'openspec.js');
    fs.writeFileSync(
      path.join(shimDir, 'openspec'),
      `#!/usr/bin/env bash\nexec "${process.execPath}" "${wsBin}" "$@"\n`,
      { mode: 0o755 }
    );
    const zprofile = `export PATH="${shimDir}:$PATH"\n`;
    fs.writeFileSync(path.join(shimDir, '.zprofile'), zprofile, 'utf8');
    fs.writeFileSync(path.join(shimDir, '.zshenv'), zprofile, 'utf8');

    contextDisclosure =
      'Authentic OpenSpec workspace: retains openspec/config.yaml and 44 openspec/specs/*/spec.md files, installs current repo skills in .claude/skills, and puts workspace v2.2.0 `openspec` CLI on PATH.';
  } else {
    // Genuine non-OpenSpec control: move substantive specs & project context to plain docs/, delete openspec/, zero skills, no openspec shim
    const specsSrc = path.join(workspaceDir, 'openspec', 'specs');
    const specsDest = path.join(workspaceDir, 'docs', 'specifications');
    fs.mkdirSync(specsDest, { recursive: true });
    if (fs.existsSync(specsSrc)) {
      for (const entry of fs.readdirSync(specsSrc, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const specFile = path.join(specsSrc, entry.name, 'spec.md');
        if (fs.existsSync(specFile)) {
          fs.copyFileSync(specFile, path.join(specsDest, `${entry.name}.md`));
        }
      }
    }
    const configPath = path.join(workspaceDir, 'openspec', 'config.yaml');
    if (fs.existsSync(configPath)) {
      const configRaw = fs.readFileSync(configPath, 'utf8');
      fs.writeFileSync(
        path.join(workspaceDir, 'docs', 'PROJECT_CONTEXT.md'),
        `# Project Context & Architecture Rules\n\n\`\`\`yaml\n${configRaw.trim()}\n\`\`\`\n`,
        'utf8'
      );
    }
    fs.rmSync(path.join(workspaceDir, 'openspec'), { recursive: true, force: true });
    fs.rmSync(path.join(workspaceDir, '.claude'), { recursive: true, force: true });
    fs.rmSync(path.join(workspaceDir, '.agents'), { recursive: true, force: true });

    contextDisclosure =
      'Genuine non-OpenSpec workspace: openspec/ removed, zero skills installed, no openspec CLI shim on PATH; identical 44 capability specs mirrored into docs/specifications/*.md and project context/rules into docs/PROJECT_CONTEXT.md.';
  }

  // Ensure node_modules & dist aren't tracked as diff noise
  const gitignorePath = path.join(workspaceDir, '.gitignore');
  const existingIgnore = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf8') : '';
  if (!existingIgnore.includes('node_modules')) {
    fs.appendFileSync(gitignorePath, '\nnode_modules/\ndist/\n', 'utf8');
  }

  const gEnv = gitEnv();
  runSync('git', ['init', '-b', 'main'], workspaceDir, gEnv);
  runSync('git', ['add', '-A'], workspaceDir, gEnv);
  const commitRes = runSync(
    'git',
    ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=', 'commit', '-m', `eval baseline ${REPLAY_BASE_COMMIT}`],
    workspaceDir,
    gEnv
  );
  if (commitRes.status !== 0) {
    throw new Error(`Baseline git commit failed: ${commitRes.stderr}`);
  }
  const baselineCommit = runSync('git', ['rev-parse', 'HEAD'], workspaceDir, gEnv).stdout.trim();

  return {
    workspaceDir,
    shimDir,
    tmpRoot,
    baselineCommit,
    skillFiles,
    skillsSha256,
    contextDisclosure,
    cleanup: () => {
      try {
        fs.rmSync(baseTmp, { recursive: true, force: true });
      } catch {
        // Ignore
      }
    },
  };
}

function runClaudeTurn(options: ClaudeTurnOptions): Promise<ClaudeTurnResult> {
  const args = [
    '-p',
    options.prompt,
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    options.permissionMode,
    '--setting-sources',
    'project',
    '--strict-mcp-config',
    '--model',
    options.model,
  ];
  if (!options.persistSession) {
    args.push('--no-session-persistence');
  }
  if (options.resumeSessionId) {
    args.push('--resume', options.resumeSessionId);
  }

  return new Promise((resolve, reject) => {
    const start = Date.now();
    const child = spawn('claude', args, {
      cwd: options.workspaceDir,
      env: options.env,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;
    let settled = false;

    child.stdout.on('data', (c: Buffer) => stdoutChunks.push(c));
    child.stderr.on('data', (c: Buffer) => stderrChunks.push(c));

    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGTERM');
        } catch {
          try {
            process.kill(child.pid, 'SIGTERM');
          } catch {
            // ignore
          }
        }
        setTimeout(() => {
          if (child.pid && !settled) {
            try {
              process.kill(-child.pid, 'SIGKILL');
            } catch {
              // ignore
            }
          }
        }, 5_000).unref();
      }
    }, options.timeoutMs);

    const finish = (exitCode: number | null, signal: NodeJS.Signals | null = null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const rawTrace = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      const durationMs = Date.now() - start;
      const parsed = parseClaudeTrace(rawTrace, durationMs, options.workspaceDir);
      resolve({ prompt: options.prompt, rawTrace, stderr, exitCode, signal, timedOut, durationMs, parsed });
    };

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code, sig) => finish(code, sig));
  });
}

function extractNativePlanPath(rawTrace: string): string | null {
  let latest: string | null = null;
  for (const line of rawTrace.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj.type === 'assistant' && Array.isArray(obj.message?.content)) {
        for (const block of obj.message.content) {
          if (
            block.type === 'tool_use' &&
            (block.name === 'Write' || block.name === 'Edit') &&
            typeof block.input?.file_path === 'string' &&
            block.input.file_path.includes('/.claude/plans/')
          ) {
            latest = block.input.file_path;
          }
        }
      }
    } catch {
      // ignore non-JSON lines
    }
  }
  return latest;
}

function listChangedFiles(workspaceDir: string, baselineCommit: string): {
  changedFiles: string[];
  untrackedFiles: string[];
  srcChanged: string[];
  testChanged: string[];
} {
  const gEnv = gitEnv();
  const tracked = runSync('git', ['diff', '--name-only', baselineCommit], workspaceDir, gEnv).stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const untracked = runSync('git', ['ls-files', '--others', '--exclude-standard'], workspaceDir, gEnv).stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
  const changedFiles = Array.from(new Set([...tracked, ...untracked])).sort();
  return {
    changedFiles,
    untrackedFiles: untracked,
    srcChanged: changedFiles.filter((f) => f.startsWith('src/')),
    testChanged: changedFiles.filter((f) => f.startsWith('test/')),
  };
}

function hasOpenSpecPlanArtifacts(workspaceDir: string): boolean {
  const changesDir = path.join(workspaceDir, 'openspec', 'changes');
  if (!fs.existsSync(changesDir)) return false;
  for (const entry of fs.readdirSync(changesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'archive') continue;
    const changeRoot = path.join(changesDir, entry.name);
    if (
      fs.existsSync(path.join(changeRoot, 'proposal.md')) &&
      fs.existsSync(path.join(changeRoot, 'tasks.md'))
    ) {
      return true;
    }
  }
  return false;
}

export function sumUsage(turns: TurnSummary[]): UsageMetrics {
  const total: UsageMetrics = {
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheCreationTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    numTurns: 0,
    toolCalls: 0,
    bashCalls: 0,
    fileEdits: 0,
    durationMs: 0,
  };
  // Claude CLI's `total_cost_usd` is cumulative across `--resume` invocations of the same sessionId.
  // Track the latest cost per distinct sessionId so resumed sessions are never double-counted.
  const costBySession = new Map<string, number>();
  let unkeyedCost = 0;
  let allHaveCost = turns.length > 0;
  for (const t of turns) {
    total.inputTokens += t.usage.inputTokens;
    total.cachedInputTokens += t.usage.cachedInputTokens;
    total.cacheCreationTokens += t.usage.cacheCreationTokens;
    total.outputTokens += t.usage.outputTokens;
    total.reasoningTokens += t.usage.reasoningTokens;
    total.totalTokens += t.usage.totalTokens;
    total.numTurns += t.usage.numTurns;
    total.toolCalls += t.usage.toolCalls;
    total.bashCalls += t.usage.bashCalls;
    total.fileEdits += t.usage.fileEdits;
    total.durationMs += t.durationMs;
    if (t.usage.costUsd === null) {
      allHaveCost = false;
    } else if (t.sessionId) {
      costBySession.set(t.sessionId, t.usage.costUsd);
    } else {
      unkeyedCost += t.usage.costUsd;
    }
  }
  if (!allHaveCost) {
    total.costUsd = null;
  } else {
    let summed = unkeyedCost;
    for (const c of costBySession.values()) summed += c;
    total.costUsd = summed;
  }
  return total;
}

function summarizeTurn(label: string, permissionMode: string, res: ClaudeTurnResult): TurnSummary {
  const loadedSkills = Array.from(
    new Set(
      res.parsed.events
        .filter((e) => e.kind === 'tool_call' && !e.isError && Boolean(e.skillName))
        .map((e) => e.skillName!)
    )
  ).sort();
  return {
    label,
    permissionMode,
    exitCode: res.exitCode,
    timedOut: res.timedOut,
    durationMs: res.durationMs,
    sessionId: res.parsed.sessionId,
    model: res.parsed.model,
    loadedSkills,
    availableSkills: res.parsed.availableSkills,
    usage: res.parsed.usage,
  };
}

function runIndependentVerification(
  workspaceDir: string,
  newTestFiles: string[],
  tmpRoot: string
): VerificationSummary {
  const verifyEnv: NodeJS.ProcessEnv = {
    ...process.env,
    TMPDIR: tmpRoot,
    TEMP: tmpRoot,
    TMP: tmpRoot,
  };
  const build = runSync(process.execPath, ['build.js'], workspaceDir, verifyEnv, 120_000);
  const buildPassed = build.status === 0;
  const buildOutput = `${build.stdout}\n${build.stderr}`.trim().slice(0, 4000);

  // Run existing core & command regression suites covering every touched subsystem
  const existingTargets = [
    'test/core/project-config.test.ts',
    'test/commands/validate.test.ts',
    'test/commands/workflow-instructions-injection.test.ts',
    'test/core/completions/command-registry.test.ts',
    'test/core/root-selection.test.ts',
    'test/core/templates/skill-templates-parity.test.ts',
  ].filter((rel) => fs.existsSync(path.join(workspaceDir, rel)));

  const reg = runSync(
    'pnpm',
    ['exec', 'vitest', 'run', ...existingTargets],
    workspaceDir,
    verifyEnv,
    180_000
  );
  const existingRegressionPassed = reg.status === 0;
  const existingRegressionSummary = `${reg.stdout}\n${reg.stderr}`.trim().slice(-3000);

  let newTestsPassed: boolean | null = null;
  let newTestsSummary = 'No new test files created.';
  if (newTestFiles.length > 0) {
    const nt = runSync(
      'pnpm',
      ['exec', 'vitest', 'run', ...newTestFiles],
      workspaceDir,
      verifyEnv,
      180_000
    );
    newTestsPassed = nt.status === 0;
    newTestsSummary = `${nt.stdout}\n${nt.stderr}`.trim().slice(-4000);
  }

  return {
    buildPassed,
    buildOutput,
    existingRegressionPassed,
    existingRegressionSummary,
    newTestFiles,
    newTestsPassed,
    newTestsSummary,
  };
}

async function runArm(
  arm: ReplayArm,
  model: string,
  timeoutMs: number,
  suiteDir: string
): Promise<void> {
  const runDir = path.join(suiteDir, arm);
  const tracesDir = path.join(runDir, 'traces');
  const artifactsDir = path.join(runDir, 'artifacts');
  fs.mkdirSync(tracesDir, { recursive: true });
  fs.mkdirSync(artifactsDir, { recursive: true });

  console.error(`[start] ${arm} (model=${model}, base=${REPLAY_BASE_COMMIT})`);
  const ws = prepareReplayWorkspace(arm);
  const env: NodeJS.ProcessEnv = {
    ...buildIsolatedEnv(ws.shimDir),
    TMPDIR: ws.tmpRoot,
    TEMP: ws.tmpRoot,
    TMP: ws.tmpRoot,
  };
  const harnessVersion = detectHarnessVersion('claude', ws.shimDir);
  const turns: TurnSummary[] = [];
  const tempPlansToDelete: string[] = [];

  let clarificationRecord: {
    triggered: boolean;
    matchedTopicIds: string[];
    agentTurn1Excerpt: string;
    productOwnerReply: string;
  } = {
    triggered: false,
    matchedTopicIds: [],
    agentTurn1Excerpt: '',
    productOwnerReply: '',
  };

  try {
    const turn1Prompt = buildTurn1Prompt(arm);
    const turn1Perm = arm === 'native-plan' ? 'plan' : 'bypassPermissions';
    console.error(`[${arm}] Turn 1 (${turn1Perm})...`);
    const t1 = await runClaudeTurn({
      prompt: turn1Prompt,
      workspaceDir: ws.workspaceDir,
      env,
      model,
      permissionMode: turn1Perm,
      persistSession: true,
      timeoutMs,
    });
    const t1FullText = extractAllAssistantText(t1.rawTrace, t1.parsed.finalResponse);
    fs.writeFileSync(path.join(tracesDir, 'turn1.jsonl'), t1.rawTrace, 'utf8');
    fs.writeFileSync(path.join(tracesDir, 'turn1-response.md'), t1FullText, 'utf8');
    turns.push(summarizeTurn('turn1', turn1Perm, t1));
    console.error(
      `[${arm}] Turn 1 done: ${(t1.durationMs / 1000).toFixed(1)}s, ${formatUsd(t1.parsed.usage.costUsd)}, tools=${t1.parsed.usage.toolCalls}`
    );

    let lastStage1Res = t1;
    let planPath = arm === 'native-plan' ? extractNativePlanPath(t1.rawTrace) : null;
    if (planPath) tempPlansToDelete.push(planPath);

    // Check if the agent paused to ask clarifying questions (equal opportunity for ALL 3 arms!)
    const t1Files = listChangedFiles(ws.workspaceDir, ws.baselineCommit);
    const shouldCheckClarification =
      (arm === 'native-direct' && t1Files.srcChanged.length === 0) ||
      (arm === 'openspec-e2e' && !hasOpenSpecPlanArtifacts(ws.workspaceDir)) ||
      arm === 'native-plan';

    if (shouldCheckClarification && t1.parsed.sessionId && !t1.timedOut) {
      const clar = buildClarificationReply(
        t1FullText,
        arm,
        arm === 'native-direct' ? 'turn1-direct' : 'stage1-plan'
      );
      if (clar.askedQuestions) {
        clarificationRecord = {
          triggered: true,
          matchedTopicIds: clar.matchedTopicIds,
          agentTurn1Excerpt: t1FullText,
          productOwnerReply: clar.reply,
        };
        console.error(
          `[${arm}] Clarification triggered (topics: ${clar.matchedTopicIds.join(', ') || 'general'}). Resuming session...`
        );
        const t2 = await runClaudeTurn({
          prompt: clar.reply,
          workspaceDir: ws.workspaceDir,
          env,
          model,
          permissionMode: turn1Perm,
          resumeSessionId: t1.parsed.sessionId,
          persistSession: false,
          timeoutMs,
        });
        const t2FullText = extractAllAssistantText(t2.rawTrace, t2.parsed.finalResponse);
        fs.writeFileSync(path.join(tracesDir, 'turn2-clarified.jsonl'), t2.rawTrace, 'utf8');
        fs.writeFileSync(path.join(tracesDir, 'turn2-response.md'), t2FullText, 'utf8');
        turns.push(summarizeTurn('turn2-clarified', turn1Perm, t2));
        lastStage1Res = t2;
        const p2 = arm === 'native-plan' ? extractNativePlanPath(t2.rawTrace) : null;
        if (p2) {
          planPath = p2;
          tempPlansToDelete.push(p2);
        }
        console.error(
          `[${arm}] Turn 2 done: ${(t2.durationMs / 1000).toFixed(1)}s, ${formatUsd(t2.parsed.usage.costUsd)}, tools=${t2.parsed.usage.toolCalls}`
        );
      }
    }

    // Preserve Stage-1 planning artifacts & execute Stage-2 implementation for 2-stage arms
    if (arm === 'native-plan') {
      const planDir = path.join(runDir, 'stage1-plan');
      fs.mkdirSync(planDir, { recursive: true });
      const planContent =
        planPath && fs.existsSync(planPath)
          ? fs.readFileSync(planPath, 'utf8')
          : lastStage1Res.parsed.finalResponse;
      fs.writeFileSync(path.join(planDir, 'PLAN.md'), planContent, 'utf8');
      fs.writeFileSync(path.join(ws.workspaceDir, 'PLAN.md'), planContent, 'utf8');

      console.error(`[${arm}] Stage 2 (fresh-session native implementation from PLAN.md)...`);
      const s2 = await runClaudeTurn({
        prompt: buildStage2Prompt('native-plan', 'PLAN.md'),
        workspaceDir: ws.workspaceDir,
        env,
        model,
        permissionMode: 'bypassPermissions',
        persistSession: false,
        timeoutMs,
      });
      fs.writeFileSync(path.join(tracesDir, 'stage2-implement.jsonl'), s2.rawTrace, 'utf8');
      fs.writeFileSync(
        path.join(tracesDir, 'stage2-response.md'),
        extractAllAssistantText(s2.rawTrace, s2.parsed.finalResponse),
        'utf8'
      );
      turns.push(summarizeTurn('stage2-implement', 'bypassPermissions', s2));
      console.error(
        `[${arm}] Stage 2 done: ${(s2.durationMs / 1000).toFixed(1)}s, ${formatUsd(s2.parsed.usage.costUsd)}, tools=${s2.parsed.usage.toolCalls}`
      );
    } else if (arm === 'openspec-e2e') {
      const s1ArtifactsDir = path.join(runDir, 'stage1-artifacts');
      const changesRoot = path.join(ws.workspaceDir, 'openspec', 'changes');
      if (fs.existsSync(changesRoot)) {
        copyDirRecursive(changesRoot, s1ArtifactsDir);
      }

      console.error(`[${arm}] Stage 2 (fresh-session /openspec-apply-change)...`);
      const s2 = await runClaudeTurn({
        prompt: buildStage2Prompt('openspec-e2e'),
        workspaceDir: ws.workspaceDir,
        env,
        model,
        permissionMode: 'bypassPermissions',
        persistSession: false,
        timeoutMs,
      });
      fs.writeFileSync(path.join(tracesDir, 'stage2-implement.jsonl'), s2.rawTrace, 'utf8');
      fs.writeFileSync(
        path.join(tracesDir, 'stage2-response.md'),
        extractAllAssistantText(s2.rawTrace, s2.parsed.finalResponse),
        'utf8'
      );
      turns.push(summarizeTurn('stage2-implement', 'bypassPermissions', s2));
      console.error(
        `[${arm}] Stage 2 done: ${(s2.durationMs / 1000).toFixed(1)}s, ${formatUsd(s2.parsed.usage.costUsd)}, tools=${s2.parsed.usage.toolCalls}`
      );
    }

    // Capture full diff + untracked files + independent verification
    const files = listChangedFiles(ws.workspaceDir, ws.baselineCommit);
    const diffRes = runSync('git', ['diff', ws.baselineCommit], ws.workspaceDir, gitEnv(), 60_000);
    fs.writeFileSync(path.join(artifactsDir, 'patch.diff'), diffRes.stdout, 'utf8');

    const untrackedRoot = path.join(artifactsDir, 'untracked');
    for (const rel of files.untrackedFiles) {
      const src = path.join(ws.workspaceDir, ...rel.split('/'));
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
      const dest = path.join(untrackedRoot, ...rel.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }

    // Also copy all modified/created src/ and test/ files in full for easy side-by-side inspection
    const fullFilesRoot = path.join(artifactsDir, 'changed-files');
    for (const rel of [...files.srcChanged, ...files.testChanged]) {
      const src = path.join(ws.workspaceDir, ...rel.split('/'));
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
      const dest = path.join(fullFilesRoot, ...rel.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }

    const newTestFiles = files.untrackedFiles.filter(
      (f) => f.startsWith('test/') && f.endsWith('.test.ts')
    );
    console.error(`[${arm}] Running independent build + regression + new test verification...`);
    const verification = runIndependentVerification(ws.workspaceDir, newTestFiles, ws.tmpRoot);

    const totalUsage = sumUsage(turns);
    const manifest = {
      arm,
      baseCommit: REPLAY_BASE_COMMIT,
      timestamp: new Date().toISOString(),
      model,
      harnessVersion,
      contextDisclosure: ws.contextDisclosure,
      skillsSha256: ws.skillsSha256,
      skillCount: Object.keys(ws.skillFiles).length,
      turns,
      totalUsage,
      files,
      verification: {
        buildPassed: verification.buildPassed,
        existingRegressionPassed: verification.existingRegressionPassed,
        newTestFiles: verification.newTestFiles,
        newTestsPassed: verification.newTestsPassed,
      },
    };

    fs.writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    fs.writeFileSync(
      path.join(runDir, 'clarification.json'),
      JSON.stringify(clarificationRecord, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(runDir, 'verification.json'),
      JSON.stringify(verification, null, 2),
      'utf8'
    );

    console.error(
      `[done] ${arm}: build=${verification.buildPassed} reg=${verification.existingRegressionPassed} newTests=${verification.newTestsPassed} (${newTestFiles.length} files) | total=${(totalUsage.durationMs / 1000).toFixed(1)}s, ${formatUsd(totalUsage.costUsd)}, tools=${totalUsage.toolCalls}, src=${files.srcChanged.length}`
    );
  } finally {
    for (const p of tempPlansToDelete) {
      try {
        if (fs.existsSync(p)) fs.rmSync(p, { force: true });
      } catch {
        // ignore
      }
    }
    ws.cleanup();
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[k] = 'true';
      } else {
        flags[k] = next;
        i++;
      }
    }
  }

  const rawArms = (flags.arms ?? 'native-direct,native-plan,openspec-e2e')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const arms: ReplayArm[] = [];
  for (const a of rawArms) {
    if (a !== 'native-direct' && a !== 'native-plan' && a !== 'openspec-e2e') {
      throw new Error(`Unsupported arm "${a}". Use: native-direct, native-plan, openspec-e2e`);
    }
    arms.push(a);
  }

  const model = flags.model ?? 'sonnet';
  const timeoutSec = Number(flags['timeout-sec'] ?? '600');
  const suiteDir = flags.out
    ? path.resolve(flags.out)
    : path.join(EVALS_ROOT, 'results', `lifecycle-replay-${Date.now()}`);

  fs.mkdirSync(suiteDir, { recursive: true });

  // Run arms in parallel (each in its own isolated temp checkout)
  await Promise.all(arms.map((arm) => runArm(arm, model, timeoutSec * 1000, suiteDir)));
  console.log(`Lifecycle replay complete. Evidence saved to: ${suiteDir}`);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  main().catch((err: unknown) => {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
