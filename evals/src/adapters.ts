import * as os from 'node:os';
import * as path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { AgentName, PromptMode, ScenarioDefinition, SkillMode } from './types.ts';

export interface AgentRunOptions {
  agent: AgentName;
  model?: string;
  workspaceDir: string;
  shimDir: string;
  scenario: ScenarioDefinition;
  skillMode: SkillMode;
  promptMode: PromptMode;
  timeoutMs: number;
}

export interface AgentRawExecution {
  prompt: string;
  rawTrace: string;
  stderr: string;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  durationMs: number;
}

const versionCache = new Map<AgentName, string>();

export function detectHarnessVersion(agent: AgentName, shimDir?: string): string {
  const cached = versionCache.get(agent);
  if (cached) return cached;

  const env = shimDir ? buildIsolatedEnv(shimDir) : process.env;
  const bin = agent === 'claude' ? 'claude' : 'codex';
  const res = spawnSync(bin, ['--version'], { env, encoding: 'utf8', timeout: 10_000 });
  const version = (res.stdout || res.stderr || 'unknown').trim().split(/\r?\n/)[0] || 'unknown';
  versionCache.set(agent, version);
  return version;
}

export function buildAgentPrompt(
  scenario: ScenarioDefinition,
  agent: AgentName,
  skillMode: SkillMode,
  promptMode: PromptMode = 'explicit'
): string {
  if (promptMode === 'natural') {
    return scenario.naturalPrompt;
  }
  const skill = scenario.expectations.expectedSkill;
  let invokeText: string;
  if (skillMode === 'none') {
    invokeText = `the \`${skill}\` OpenSpec workflow`;
  } else if (agent === 'claude') {
    invokeText = `/${skill}`;
  } else {
    invokeText = `$${skill}`;
  }
  return scenario.promptTemplate.replace(/\{\{skill_invoke\}\}/g, invokeText);
}

export function buildIsolatedEnv(shimDir: string): NodeJS.ProcessEnv {
  const home = os.homedir();
  const extraPaths = [
    shimDir,
    path.join(home, '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  const currentPath = process.env.PATH ?? '';
  const mergedPath = [...extraPaths, currentPath].filter(Boolean).join(path.delimiter);

  return {
    ...process.env,
    PATH: mergedPath,
    ZDOTDIR: shimDir,
    OPENSPEC_TELEMETRY: '0',
    DO_NOT_TRACK: '1',
  };
}

function buildCommand(
  agent: AgentName,
  prompt: string,
  model?: string
): { bin: string; args: string[] } {
  if (agent === 'claude') {
    const args = [
      '-p',
      prompt,
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      'bypassPermissions',
      '--no-session-persistence',
      '--setting-sources',
      'project',
      '--strict-mcp-config',
    ];
    if (model) {
      args.push('--model', model);
    }
    return { bin: 'claude', args };
  }

  const args = [
    'exec',
    prompt,
    '--json',
    '--ephemeral',
    '--dangerously-bypass-approvals-and-sandbox',
    '--ignore-user-config',
    '--ignore-rules',
  ];
  if (model) {
    args.push('--model', model);
  }
  return { bin: 'codex', args };
}

function killProcessTree(pid: number | undefined, signal: NodeJS.Signals): void {
  if (!pid) return;
  if (process.platform !== 'win32') {
    try {
      // Negative PID targets the entire detached process group on POSIX
      process.kill(-pid, signal);
      return;
    } catch {
      // Fallback to direct child signal if group already ended
    }
  }
  try {
    process.kill(pid, signal);
  } catch {
    // Ignore ESRCH
  }
}

/**
 * Execute a real coding agent headlessly in the prepared workspace and capture
 * its raw JSONL trajectory stream, stderr, exit status, and wall-clock duration.
 *
 * Uses a detached process group on POSIX so timeouts terminate any descendant
 * subprocesses and bounds post-kill stream waiting so leaked stdout FDs never hang.
 */
export function runAgent(options: AgentRunOptions): Promise<AgentRawExecution> {
  const prompt = buildAgentPrompt(
    options.scenario,
    options.agent,
    options.skillMode,
    options.promptMode
  );
  const { bin, args } = buildCommand(options.agent, prompt, options.model);
  const env = buildIsolatedEnv(options.shimDir);

  return new Promise((resolve, reject) => {
    const start = Date.now();
    const child = spawn(bin, args, {
      cwd: options.workspaceDir,
      env,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;
    let exited = false;
    let exitedCode: number | null = null;
    let exitedSignal: NodeJS.Signals | null = null;
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    let drainTimer: ReturnType<typeof setTimeout> | null = null;

    child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

    const clearTimers = (): void => {
      clearTimeout(timer);
      if (killTimer !== null) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      if (drainTimer !== null) {
        clearTimeout(drainTimer);
        drainTimer = null;
      }
    };

    const finish = (exitCode: number | null, signal: NodeJS.Signals | null = null): void => {
      if (settled) return;
      settled = true;
      clearTimers();
      resolve({
        prompt,
        rawTrace: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        exitCode,
        signal,
        timedOut,
        durationMs: Date.now() - start,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      if (!exited) {
        killProcessTree(child.pid, 'SIGTERM');
        killTimer = setTimeout(() => {
          if (!exited) {
            killProcessTree(child.pid, 'SIGKILL');
          }
          // Bound stream waiting after SIGKILL in case a grandchild still holds stdout open
          drainTimer = setTimeout(() => {
            child.stdout.destroy();
            child.stderr.destroy();
            finish(exitedCode, exitedSignal);
          }, 2_000);
          drainTimer.unref();
        }, 5_000);
        killTimer.unref();
      }
    }, options.timeoutMs);

    child.on('error', (err) => {
      exited = true;
      if (settled) return;
      settled = true;
      clearTimers();
      reject(new Error(`Failed to launch "${bin}": ${err.message}`));
    });

    child.on('exit', (code, signal) => {
      exited = true;
      exitedCode = code;
      exitedSignal = signal;
      if (timedOut && drainTimer === null) {
        drainTimer = setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
          finish(exitedCode, exitedSignal);
        }, 2_000);
        drainTimer.unref();
      }
    });

    child.on('close', (code, signal) => {
      exited = true;
      finish(code, signal);
    });
  });
}
