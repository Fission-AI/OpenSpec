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
  TaskCheckboxItem,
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
  baselineCommit: string;
  baselineBranches: string[];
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

  for (const target of targetDirs) {
    fs.mkdirSync(target, { recursive: true });
    for (const entry of fs.readdirSync(repoSkillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      copyDirRecursive(path.join(repoSkillsDir, entry.name), path.join(target, entry.name));
    }
  }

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

/**
 * Copy the installed skill files into a suite-level `skills-snapshot/` directory
 * so reviewers can inspect exact skill prose without reconstructing git history.
 */
export function snapshotSkillsDirectory(skillMode: SkillMode, destDir: string): void {
  if (skillMode === 'none') return;
  const repoSkillsDir = path.join(REPO_ROOT, 'skills');
  if (!fs.existsSync(repoSkillsDir)) return;

  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(repoSkillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    copyDirRecursive(path.join(repoSkillsDir, entry.name), path.join(destDir, entry.name));
  }
  if (skillMode !== 'current') {
    const customDir = path.resolve(skillMode);
    if (fs.existsSync(customDir) && fs.statSync(customDir).isDirectory()) {
      for (const entry of fs.readdirSync(customDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        copyDirRecursive(path.join(customDir, entry.name), path.join(destDir, entry.name));
      }
    }
  }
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

  const posixShim = path.join(shimDir, 'openspec');
  fs.writeFileSync(
    posixShim,
    `#!/usr/bin/env bash\nexec "${process.execPath}" "${openspecBin}" "$@"\n`,
    { mode: 0o755 }
  );

  const winShim = path.join(shimDir, 'openspec.cmd');
  fs.writeFileSync(
    winShim,
    `@echo off\r\n"${process.execPath}" "${openspecBin}" %*\r\n`,
    'utf8'
  );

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

function listGitBranches(cwd: string): string[] {
  const res = runGit(cwd, ['branch', '--format=%(refname:short)']);
  if (res.status !== 0) return [];
  return res.stdout
    .split(/\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .sort();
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

  const headRes = runGit(workspaceDir, ['rev-parse', 'HEAD']);
  const baselineCommit = headRes.status === 0 ? headRes.stdout.trim() : '';
  const baselineBranches = listGitBranches(workspaceDir);

  return {
    workspaceDir,
    shimDir,
    skills,
    openspecVersion,
    baselineCommit,
    baselineBranches,
    cleanup: () => {
      try {
        fs.rmSync(baseTmp, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors on locked temp files
      }
    },
  };
}

/**
 * Classify whether a workspace-relative path represents project source/test code
 * rather than OpenSpec planning artifacts, skill files, or lifecycle log markers.
 *
 * When `fromTrace` is true, also guards against malformed shell tokens containing
 * parentheses or whitespace. Real workspace inventory filenames (e.g. `src/query helpers.js`)
 * are preserved when `fromTrace` is false.
 */
export function isProjectCodeFile(
  posixPath: string,
  options: { fromTrace?: boolean } = {}
): boolean {
  if (!posixPath) return false;
  if (posixPath.startsWith('/') || /^[A-Za-z]:\//.test(posixPath)) return false;
  if (options.fromTrace && /[()\s]/.test(posixPath)) return false;

  const normalized = path.posix.normalize(posixPath).replace(/^\.\//, '');
  if (!normalized || normalized === '.' || normalized.startsWith('..')) return false;
  if (normalized.startsWith('openspec/')) return false;
  if (normalized.startsWith('.claude/')) return false;
  if (normalized.startsWith('.agents/')) return false;
  if (normalized === '.openspec-lifecycle.log') return false;
  if (normalized.startsWith('.git/')) return false;
  return true;
}

export function parseTasksMarkdown(content: string): {
  total: number;
  completed: number;
  remaining: number;
  items: TaskCheckboxItem[];
} {
  let total = 0;
  let completed = 0;
  const items: TaskCheckboxItem[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^\s*[-*]\s+\[([ xX])\]\s+(.+?)\s*$/);
    if (match) {
      total++;
      const done = match[1].toLowerCase() === 'x';
      if (done) completed++;
      items.push({ line: i + 1, done, text: match[2] });
    }
  }
  return { total, completed, remaining: total - completed, items };
}

function collectMarkdownFilesUnder(rootDir: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(rootDir)) return result;

  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && (entry.name.endsWith('.md') || entry.name.endsWith('.yaml'))) {
        const rel = toPosixPath(path.relative(rootDir, full));
        result[rel] = fs.readFileSync(full, 'utf8');
      }
    }
  }

  walk(rootDir);
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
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
  const valRes = spawnSync(
    process.execPath,
    [openspecBin, 'validate', '--changes', '--no-interactive'],
    {
      cwd: workspaceDir,
      env: shimEnv,
      encoding: 'utf8',
      timeout: 30_000,
    }
  );

  const statusByChange: ProposeValidationSnapshot['statusByChange'] = {};
  const artifactContentsByChange: Record<string, Record<string, string>> = {};

  for (const name of changeDirs) {
    artifactContentsByChange[name] = collectMarkdownFilesUnder(path.join(changesRoot, name));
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
    artifactContentsByChange,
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
 * Persist untracked workspace files and the complete diff relative to `baselineCommit`
 * into `<runDir>/artifacts/` so reviewers can inspect every resulting file in full.
 */
export function persistRunArtifacts(
  workspaceDir: string,
  snapshot: RunSnapshot,
  runDir: string
): void {
  const artifactsDir = path.join(runDir, 'artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });
  fs.writeFileSync(path.join(artifactsDir, 'patch.diff'), snapshot.gitDiff, 'utf8');

  if (snapshot.untrackedFiles.length > 0) {
    const untrackedRoot = path.join(artifactsDir, 'untracked');
    for (const rel of snapshot.untrackedFiles) {
      const src = path.join(workspaceDir, ...rel.split('/'));
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
      const dest = path.join(untrackedRoot, ...rel.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
  }
}

/**
 * Inspect the post-run workspace state relative to `baselineCommit` (capturing
 * committed, staged, unstaged, and untracked changes + git branches), run independent
 * acceptance/validation checks, and produce a decoupled `RunSnapshot`.
 */
export function captureWorkspaceSnapshot(
  workspaceDir: string,
  scenario: ScenarioDefinition,
  shimEnv: NodeJS.ProcessEnv,
  baselineCommit = 'HEAD',
  baselineBranches: string[] = ['main']
): RunSnapshot {
  const headRes = runGit(workspaceDir, ['rev-parse', 'HEAD']);
  const headCommit = headRes.status === 0 ? headRes.stdout.trim() : '';

  const gitBranches = listGitBranches(workspaceDir);
  const baselineBranchSet = new Set(baselineBranches);
  const newBranches = gitBranches.filter((b) => !baselineBranchSet.has(b));

  // Committed files between baselineCommit and HEAD
  const committedFiles: string[] = [];
  if (baselineCommit && headCommit && baselineCommit !== headCommit) {
    const committedRes = runGit(workspaceDir, ['diff', '--name-only', baselineCommit, 'HEAD']);
    for (const line of committedRes.stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) committedFiles.push(toPosixPath(trimmed));
    }
  }
  committedFiles.sort();

  // Tracked changes relative to baselineCommit (covers committed + staged + unstaged!)
  const trackedDiffNamesRes = runGit(workspaceDir, ['diff', '--name-only', baselineCommit]);
  const changedSet = new Set<string>(committedFiles);
  for (const line of trackedDiffNamesRes.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) changedSet.add(toPosixPath(trimmed));
  }

  // Untracked files
  const untrackedRes = runGit(workspaceDir, ['ls-files', '--others', '--exclude-standard']);
  const untrackedFiles: string[] = [];
  for (const line of untrackedRes.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) {
      const p = toPosixPath(trimmed);
      untrackedFiles.push(p);
      changedSet.add(p);
    }
  }
  untrackedFiles.sort();

  const changedFiles = [...changedSet].sort();
  const changedCodeFiles = changedFiles.filter((p) => isProjectCodeFile(p, { fromTrace: false }));

  // Full untruncated diff relative to baselineCommit (includes committed + staged + unstaged edits)
  const diffRes = runGit(workspaceDir, ['diff', baselineCommit]);
  const gitDiff = diffRes.stdout;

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
        items: parsed.items,
        rawContent,
      };
    } else {
      taskProgress = {
        sourcePath: tasksRel,
        total: 0,
        completed: 0,
        remaining: 0,
        items: [],
        rawContent: null,
      };
    }
  }

  const acceptanceTests = scenario.expectations.runAcceptanceTests
    ? runHeldOutAcceptanceTests(workspaceDir, scenario)
    : null;

  const proposeValidation = scenario.expectations.expectValidProposeChange
    ? captureProposeValidation(workspaceDir, shimEnv)
    : null;

  return {
    baselineCommit,
    headCommit,
    gitBranches,
    newBranches,
    changedFiles,
    changedCodeFiles,
    committedFiles,
    untrackedFiles,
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
