import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import type { AgentName, ScenarioDefinition, SkillMode } from './types.ts';

export interface AgentRunOptions {
  agent: AgentName;
  model?: string;
  workspaceDir: string;
  shimDir: string;
  scenario: ScenarioDefinition;
  skillMode: SkillMode;
  timeoutMs: number;
}

export interface AgentRawExecution {
  prompt: string;
  rawTrace: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
}

export function buildAgentPrompt(
  scenario: ScenarioDefinition,
  agent: AgentName,
  skillMode: SkillMode
): string {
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

/**
 * Execute a real coding agent headlessly in the prepared workspace and capture
 * its raw JSONL trajectory stream, stderr, exit status, and wall-clock duration.
 */
export function runAgent(options: AgentRunOptions): Promise<AgentRawExecution> {
  const prompt = buildAgentPrompt(options.scenario, options.agent, options.skillMode);
  const { bin, args } = buildCommand(options.agent, prompt, options.model);
  const env = buildIsolatedEnv(options.shimDir);

  return new Promise((resolve, reject) => {
    const start = Date.now();
    const child = spawn(bin, args, {
      cwd: options.workspaceDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;
    let exited = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;

    child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

    const clearTimers = (): void => {
      clearTimeout(timer);
      if (killTimer !== null) {
        clearTimeout(killTimer);
        killTimer = null;
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      if (!exited) {
        child.kill('SIGTERM');
        killTimer = setTimeout(() => {
          if (!exited) {
            child.kill('SIGKILL');
          }
        }, 5_000);
        killTimer.unref();
      }
    }, options.timeoutMs);

    child.on('error', (err) => {
      exited = true;
      clearTimers();
      reject(new Error(`Failed to launch "${bin}": ${err.message}`));
    });

    child.on('close', (code) => {
      exited = true;
      clearTimers();
      resolve({
        prompt,
        rawTrace: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        exitCode: code,
        timedOut,
        durationMs: Date.now() - start,
      });
    });
  });
}
