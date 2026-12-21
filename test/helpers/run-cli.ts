import { type ChildProcess, spawn } from 'child_process';
import { existsSync, promises as fs, readdirSync, statSync } from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const projectRoot = path.resolve(__dirname, '..', '..');
const cliEntry = path.join(projectRoot, 'dist', 'cli', 'index.js');
const DEFAULT_CLI_TIMEOUT_MS = 30_000;
// Set to a standalone binary (scripts/binary/build.mjs) to run every CLI test
// against it instead of `node dist/cli/index.js`.
export const testBinary = process.env.OPENSPEC_TEST_BINARY ? path.resolve(process.env.OPENSPEC_TEST_BINARY) : undefined;

let buildPromise: Promise<void> | undefined;
const activeCliChildren = new Set<ChildProcess>();

interface RunCommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

interface RunCLIOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
  timeoutMs?: number;
}

export interface RunCLIResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  command: string;
}

function runCommand(command: string, args: string[], options: RunCommandOptions = {}) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? projectRoot,
      env: { ...process.env, ...options.env },
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    child.on('error', (error) => reject(error));
    child.on('close', (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        const reason = signal ? `signal ${signal}` : `exit code ${code}`;
        reject(new Error(`Command failed (${reason}): ${command} ${args.join(' ')}`));
      }
    });
  });
}

function mergeEnv(
  ...sources: Array<NodeJS.ProcessEnv | undefined>
): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = {};

  for (const source of sources) {
    if (!source) continue;
    for (const [key, value] of Object.entries(source)) {
      if (value === undefined) continue;

      if (process.platform === 'win32') {
        const existingKey = Object.keys(merged).find(
          (candidate) => candidate.toLowerCase() === key.toLowerCase()
        );
        if (existingKey && existingKey !== key) {
          delete merged[existingKey];
        }
      }

      merged[key] = value;
    }
  }

  return merged;
}

function terminateProcessTree(child: ChildProcess): void {
  if (!child.pid || child.killed) {
    return;
  }

  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
      stdio: 'ignore',
      windowsHide: true,
    }).on('error', () => {
      child.kill('SIGKILL');
    });
    return;
  }

  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

function formatOutputTail(output: string): string {
  const lines = output.trimEnd().split(/\r?\n/);
  return lines.slice(-20).join('\n');
}

export function terminateActiveCliChildren(): void {
  for (const child of activeCliChildren) {
    terminateProcessTree(child);
  }
}

// Tests run the compiled CLI in dist/, so a build older than src/ would test
// the previous code and pass or fail for the wrong reason.
function cliBuildIsStale(): boolean {
  const builtAt = statSync(cliEntry).mtimeMs;
  const sources = readdirSync(path.join(projectRoot, 'src'), { recursive: true, withFileTypes: true });
  return sources.some(
    (entry) => entry.isFile() && statSync(path.join(entry.parentPath, entry.name)).mtimeMs > builtAt
  );
}

/**
 * Builds the CLI when dist/ is missing. With `rebuildIfStale`, also rebuilds
 * when a source file is newer than the build. Only the global setup passes it:
 * that runs once per test run, before any worker could race a rebuild.
 */
export async function ensureCliBuilt(options: { rebuildIfStale?: boolean } = {}) {
  if (existsSync(cliEntry) && !(options.rebuildIfStale && cliBuildIsStale())) {
    return;
  }

  if (!buildPromise) {
    buildPromise = runCommand('pnpm', ['run', 'build']).catch((error) => {
      buildPromise = undefined;
      throw error;
    });
  }

  await buildPromise;

  if (!existsSync(cliEntry)) {
    throw new Error('CLI entry point missing after build. Expected dist/cli/index.js');
  }
}

export async function runCLI(args: string[] = [], options: RunCLIOptions = {}): Promise<RunCLIResult> {
  if (!testBinary) await ensureCliBuilt();

  const finalArgs = Array.isArray(args) ? args : [args];
  const [command, commandArgs] = testBinary
    ? [testBinary, finalArgs]
    : [process.execPath, [cliEntry, ...finalArgs]];
  // What actually runs, so a failure names the binary when testing one.
  const invocation = [command, ...commandArgs].join(' ');
  const explicitConfigHome = options.env?.XDG_CONFIG_HOME;
  const isolatedConfigHome =
    explicitConfigHome !== undefined
      ? undefined
      : await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-cli-config-'));

  return new Promise<RunCLIResult>((resolve, reject) => {
    const timeoutMs = options.timeoutMs ?? DEFAULT_CLI_TIMEOUT_MS;
    const child = spawn(command, commandArgs, {
      cwd: options.cwd ?? projectRoot,
      env: mergeEnv(
        process.env,
        {
          OPENSPEC_TELEMETRY: '0',
          OPEN_SPEC_INTERACTIVE: '0',
          XDG_CONFIG_HOME: explicitConfigHome ?? isolatedConfigHome,
        },
        options.env
      ),
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });

    // Prevent child process from keeping the event loop alive
    child.unref();
    activeCliChildren.add(child);

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timeout = setTimeout(() => {
      timedOut = true;
      terminateProcessTree(child);
    }, timeoutMs);

    child.stdout?.setEncoding('utf-8');
    child.stdout?.on('data', (chunk) => {
      stdout += chunk;
    });

    child.stderr?.setEncoding('utf-8');
    child.stderr?.on('data', (chunk) => {
      stderr += chunk;
    });

    child.on('error', (error) => {
      clearTimeout(timeout);
      activeCliChildren.delete(child);
      // Explicitly destroy streams to prevent hanging handles
      child.stdout?.destroy();
      child.stderr?.destroy();
      child.stdin?.destroy();
      reject(error);
    });

    child.on('close', (code, signal) => {
      clearTimeout(timeout);
      activeCliChildren.delete(child);
      // Explicitly destroy streams to prevent hanging handles
      child.stdout?.destroy();
      child.stderr?.destroy();
      child.stdin?.destroy();
      if (timedOut) {
        reject(
          new Error(
            [
              `CLI command timed out after ${timeoutMs}ms: ${invocation}`,
              stderr ? `stderr tail:\n${formatOutputTail(stderr)}` : '',
              stdout ? `stdout tail:\n${formatOutputTail(stdout)}` : '',
            ]
              .filter(Boolean)
              .join('\n\n')
          )
        );
        return;
      }
      resolve({
        exitCode: code,
        signal,
        stdout,
        stderr,
        timedOut,
        command: invocation,
      });
    });

    if (options.input && child.stdin) {
      child.stdin.end(options.input);
    } else if (child.stdin) {
      child.stdin.end();
    }
  }).finally(async () => {
    if (isolatedConfigHome) {
      // Never let cleanup replace the CLI result or a genuine CLI failure.
      await fs.rm(isolatedConfigHome, { recursive: true, force: true }).catch(() => {});
    }
  });
}

export const cliProjectRoot = projectRoot;
