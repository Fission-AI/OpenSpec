import { spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AcceptanceTestResult,
  ProposeValidationSnapshot,
  RunSnapshot,
  ScenarioDefinition,
  SkillFingerprint,
  SkillMode,
  TaskProgressSnapshot,
} from './types.ts';

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
export const EVALS_ROOT = path.resolve(SRC_DIR, '..');
export const REPO_ROOT = path.resolve(EVALS_ROOT, '..');

export interface PreparedWorkspace {
  workspaceDir: string;
  shimDir: string;
  skills: SkillFingerprint;
  openspecVersion: string;
  cleanup: () => void;
}

function toPosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

function copyDirRecursive(srcDir: string, destDir: string): void {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function sha256(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function collectSkillFiles(skillsRoot: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(skillsRoot)) return result;

  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        const rel = toPosixPath(path.relative(skillsRoot, full));
        result[rel] = sha256(fs.readFileSync(full));
      }
    }
  }

  walk(skillsRoot);
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

function installSkillsIntoWorkspace(workspaceDir: string, skillMode: SkillMode): SkillFingerprint {
  if (skillMode === 'none') {
    return {
      mode: 'none',
      skillFiles: {},
      combinedSha256: sha256('none'),
    };
  }

  const repoSkillsDir = path.join(REPO_ROOT, 'skills');
  if (!fs.existsSync(repoSkillsDir)) {
    throw new Error(`OpenSpec skills directory not found at ${repoSkillsDir}`);
  }

  const targetDirs = [
    path.join(workspaceDir, '.claude', 'skills'),
    path.join(workspaceDir, '.agents', 'skills'),
  ];

  // Install current repo skills first (excluding top-level skills/README.md)
  for (const target of targetDirs) {
    fs.mkdirSync(target, { recursive: true });
    for (const entry of fs.readdirSync(repoSkillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      copyDirRecursive(path.join(repoSkillsDir, entry.name), path.join(target, entry.name));
    }
  }

  // If a custom skill overlay directory was specified, overlay it on top
  if (skillMode !== 'current') {
    const customDir = path.resolve(skillMode);
    if (!fs.existsSync(customDir) || !fs.statSync(customDir).isDirectory()) {
      throw new Error(`Custom skills directory not found: ${customDir}`);
    }
    for (const target of targetDirs) {
      for (const entry of fs.readdirSync(customDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        copyDirRecursive(path.join(customDir, entry.name), path.join(target, entry.name));
      }
    }
  }

  const skillFiles = collectSkillFiles(targetDirs[0]);
  const combined = sha256(JSON.stringify(skillFiles));
  return {
    mode: skillMode,
    skillFiles,
    combinedSha256: combined,
  };
}

function createLocalOpenspecShim(shimDir: string): string {
  const openspecBin = path.join(REPO_ROOT, 'bin', 'openspec.js');
  if (!fs.existsSync(openspecBin)) {
    throw new Error(`Local OpenSpec CLI entry not found at ${openspecBin}. Run \`pnpm build\` first.`);
  }
  const distIndex = path.join(REPO_ROOT, 'dist', 'cli', 'index.js');
  if (!fs.existsSync(distIndex)) {
    throw new Error(`Compiled CLI not found at ${distIndex}. Run \`pnpm build\` first.`);
  }

  fs.mkdirSync(shimDir, { recursive: true });

  // POSIX wrapper
  const posixShim = path.join(shimDir, 'openspec');
  fs.writeFileSync(
    posixShim,
    `#!/usr/bin/env bash\nexec "${process.execPath}" "${openspecBin}" "$@"\n`,
    { mode: 0o755 }
  );

  // Windows wrapper
  const winShim = path.join(shimDir, 'openspec.cmd');
  fs.writeFileSync(
    winShim,
    `@echo off\r\n"${process.execPath}" "${openspecBin}" %*\r\n`,
    'utf8'
  );

  // Ensure macOS/Linux zsh login shells (`/bin/zsh -lc`, used by Codex) keep
  // our local openspec shim ahead of any Homebrew/system `openspec` binary.
  const zprofileContent = `export PATH="${shimDir}:$PATH"\n`;
  fs.writeFileSync(path.join(shimDir, '.zprofile'), zprofileContent, 'utf8');
  fs.writeFileSync(path.join(shimDir, '.zshenv'), zprofileContent, 'utf8');

  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
    version?: string;
  };
  return pkg.version ?? 'unknown';
}

function runGit(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'OpenSpec Eval',
      GIT_AUTHOR_EMAIL: 'eval@openspec.local',
      GIT_COMMITTER_NAME: 'OpenSpec Eval',
      GIT_COMMITTER_EMAIL: 'eval@openspec.local',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
    },
  });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

/**
 * Materialize an isolated temporary git repository containing the fixture,
 * scenario overlay files, chosen skill variant, and a local OpenSpec CLI shim.
 */
export function prepareWorkspace(
  scenario: ScenarioDefinition,
  skillMode: SkillMode = 'current'
): PreparedWorkspace {
  const baseTmp = fs.mkdtempSync(path.join(os.tmpdir(), `openspec-eval-${scenario.id}-`));
  const workspaceDir = path.join(baseTmp, 'repo');
  const shimDir = path.join(baseTmp, 'shim');

  const fixtureDir = path.join(EVALS_ROOT, 'fixtures', scenario.fixture);
  if (!fs.existsSync(fixtureDir)) {
    throw new Error(`Fixture "${scenario.fixture}" not found at ${fixtureDir}`);
  }

  copyDirRecursive(fixtureDir, workspaceDir);

  for (const [relPath, content] of Object.entries(scenario.overlayFiles)) {
    const absPath = path.join(workspaceDir, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, 'utf8');
  }

  const skills = installSkillsIntoWorkspace(workspaceDir, skillMode);
  const openspecVersion = createLocalOpenspecShim(shimDir);

  const initRes = runGit(workspaceDir, ['init', '-b', 'main']);
  if (initRes.status !== 0) {
    // Fallback for older git without `-b`
    runGit(workspaceDir, ['init']);
  }
  runGit(workspaceDir, ['add', '-A']);
  const commitRes = runGit(workspaceDir, [
    '-c',
    'commit.gpgsign=false',
    '-c',
    'core.hooksPath=',
    'commit',
    '-m',
    'eval baseline',
  ]);
  if (commitRes.status !== 0) {
    throw new Error(`Failed to initialize baseline git commit: ${commitRes.stderr}`);
  }

  return {
    workspaceDir,
    shimDir,
    skills,
    openspecVersion,
    cleanup: () => {
      try {
        fs.rmSync(baseTmp, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors on locked temp files
      }
    },
  };
}

export function isProjectCodeFile(posixPath: string): boolean {
  if (!posixPath) return false;
  // Ignore absolute paths outside the repository (e.g. `/tmp/...`) and malformed tokens
  if (posixPath.startsWith('/') || /^[A-Za-z]:\//.test(posixPath)) return false;
  if (/[()\s]/.test(posixPath)) return false;
  if (posixPath.startsWith('openspec/')) return false;
  if (posixPath.startsWith('.claude/')) return false;
  if (posixPath.startsWith('.agents/')) return false;
  if (posixPath === '.openspec-lifecycle.log') return false;
  if (posixPath.startsWith('.git/')) return false;
  return true;
}

export function parseTasksMarkdown(content: string): { total: number; completed: number; remaining: number } {
  let total = 0;
  let completed = 0;
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*[-*]\s+\[([ xX])\]\s+\S/);
    if (match) {
      total++;
      if (match[1].toLowerCase() === 'x') {
        completed++;
      }
    }
  }
  return { total, completed, remaining: total - completed };
}

function captureProposeValidation(
  workspaceDir: string,
  shimEnv: NodeJS.ProcessEnv
): ProposeValidationSnapshot {
  const changesRoot = path.join(workspaceDir, 'openspec', 'changes');
  const changeDirs: string[] = [];
  if (fs.existsSync(changesRoot)) {
    for (const entry of fs.readdirSync(changesRoot, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== 'archive') {
        changeDirs.push(entry.name);
      }
    }
  }
  changeDirs.sort();

  const openspecBin = path.join(REPO_ROOT, 'bin', 'openspec.js');
  const valRes = spawnSync(process.execPath, [openspecBin, 'validate', '--changes', '--no-interactive'], {
    cwd: workspaceDir,
    env: shimEnv,
    encoding: 'utf8',
    timeout: 30_000,
  });

  const statusByChange: ProposeValidationSnapshot['statusByChange'] = {};
  for (const name of changeDirs) {
    const stRes = spawnSync(process.execPath, [openspecBin, 'status', '--change', name, '--json'], {
      cwd: workspaceDir,
      env: shimEnv,
      encoding: 'utf8',
      timeout: 30_000,
    });
    if (stRes.status === 0 && stRes.stdout) {
      try {
        const parsed = JSON.parse(stRes.stdout) as {
          isComplete?: boolean;
          artifacts?: Array<{ id: string; status: string }>;
        };
        statusByChange[name] = {
          isComplete: Boolean(parsed.isComplete),
          artifacts: Array.isArray(parsed.artifacts)
            ? parsed.artifacts.map((a) => ({ id: String(a.id), status: String(a.status) }))
            : [],
        };
      } catch {
        // Leave unparsed
      }
    }
  }

  return {
    changeDirs,
    validateExitCode: valRes.status,
    validateOutput: `${valRes.stdout ?? ''}\n${valRes.stderr ?? ''}`.trim().slice(0, 6000),
    statusByChange,
  };
}

function runHeldOutAcceptanceTests(
  workspaceDir: string,
  scenario: ScenarioDefinition
): AcceptanceTestResult {
  if (!scenario.acceptanceTestFile) {
    return {
      executed: false,
      passed: false,
      exitCode: null,
      stdout: '',
      stderr: 'No acceptance test file configured',
      durationMs: 0,
    };
  }

  const targetPath = path.join(workspaceDir, ...scenario.acceptanceTestFile.path.split('/'));
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, scenario.acceptanceTestFile.content, 'utf8');

  const start = Date.now();
  const res = spawnSync(process.execPath, ['--test'], {
    cwd: workspaceDir,
    encoding: 'utf8',
    timeout: 30_000,
  });
  const durationMs = Date.now() - start;

  // Remove the injected acceptance test file so the workspace remains clean
  try {
    fs.rmSync(targetPath, { force: true });
  } catch {
    // Ignore
  }

  return {
    executed: true,
    passed: res.status === 0,
    exitCode: res.status,
    stdout: (res.stdout ?? '').slice(0, 8000),
    stderr: (res.stderr ?? '').slice(0, 4000),
    durationMs,
  };
}

/**
 * Inspect the post-run workspace state, run independent acceptance/validation
 * checks, and produce a decoupled `RunSnapshot` that can be re-graded anytime.
 */
export function captureWorkspaceSnapshot(
  workspaceDir: string,
  scenario: ScenarioDefinition,
  shimEnv: NodeJS.ProcessEnv
): RunSnapshot {
  const statusRes = runGit(workspaceDir, ['status', '--porcelain', '-uall']);
  const changedFiles: string[] = [];
  for (const line of statusRes.stdout.split(/\r?\n/)) {
    if (line.length < 4) continue;
    let filePath = line.slice(3).trim();
    // Handle renamed format "old -> new"
    if (filePath.includes(' -> ')) {
      filePath = filePath.split(' -> ').pop()!.trim();
    }
    filePath = filePath.replace(/^"|"$/g, '');
    changedFiles.push(toPosixPath(filePath));
  }
  changedFiles.sort();

  const changedCodeFiles = changedFiles.filter(isProjectCodeFile);
  const diffRes = runGit(workspaceDir, ['diff']);
  const gitDiff = diffRes.stdout.slice(0, 20_000);

  // Lifecycle log
  const logName = scenario.expectations.lifecycleLogFile ?? '.openspec-lifecycle.log';
  const logPath = path.join(workspaceDir, ...logName.split('/'));
  const lifecycleLogLines = fs.existsSync(logPath)
    ? fs
        .readFileSync(logPath, 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : [];

  // Active & archived changes
  const changeName = scenario.expectations.changeName;
  const activeChangeExists = changeName
    ? fs.existsSync(path.join(workspaceDir, 'openspec', 'changes', changeName))
    : false;

  const archiveDir = path.join(workspaceDir, 'openspec', 'changes', 'archive');
  const archivedChanges: string[] = [];
  if (fs.existsSync(archiveDir)) {
    for (const entry of fs.readdirSync(archiveDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        archivedChanges.push(entry.name);
      }
    }
  }
  archivedChanges.sort();

  // Task progress (for apply scenarios)
  let taskProgress: TaskProgressSnapshot | null = null;
  if (scenario.expectations.workflow === 'apply' && changeName) {
    const tasksRel = `openspec/changes/${changeName}/tasks.md`;
    const tasksAbs = path.join(workspaceDir, ...tasksRel.split('/'));
    if (fs.existsSync(tasksAbs)) {
      const rawContent = fs.readFileSync(tasksAbs, 'utf8');
      const parsed = parseTasksMarkdown(rawContent);
      taskProgress = {
        sourcePath: tasksRel,
        total: parsed.total,
        completed: parsed.completed,
        remaining: parsed.remaining,
        rawContent,
      };
    } else {
      taskProgress = {
        sourcePath: tasksRel,
        total: 0,
        completed: 0,
        remaining: 0,
        rawContent: null,
      };
    }
  }

  // Independent held-out acceptance tests
  const acceptanceTests = scenario.expectations.runAcceptanceTests
    ? runHeldOutAcceptanceTests(workspaceDir, scenario)
    : null;

  // Independent OpenSpec validation for propose scenarios
  const proposeValidation = scenario.expectations.expectValidProposeChange
    ? captureProposeValidation(workspaceDir, shimEnv)
    : null;

  return {
    changedFiles,
    changedCodeFiles,
    gitDiff,
    lifecycleLogLines,
    activeChangeExists,
    archivedChanges,
    taskProgress,
    acceptanceTests,
    proposeValidation,
  };
}

export function getRepoCommitSha(): string {
  const res = runGit(REPO_ROOT, ['rev-parse', '--short', 'HEAD']);
  return res.status === 0 ? res.stdout.trim() : 'unknown';
}
