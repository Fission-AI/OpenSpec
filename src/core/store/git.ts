import { execFile } from 'node:child_process';
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';

import { FileSystemUtils } from '../../utils/file-system.js';
import { StoreError } from './errors.js';

const fs = nodeFs.promises;
const rawExecFileAsync = promisify(execFile);

/**
 * Bounds every read-only git probe. Without a timeout a wedged network mount, an
 * fsmonitor daemon, or a credential/GPG prompt hangs the CLI forever; without a
 * raised maxBuffer a very large dirty tree makes `git status --porcelain` throw
 * ENOBUFS, which the probes below would otherwise report as "no git facts".
 * A probe writes nothing, so a hard kill is safe.
 */
export const GIT_EXEC_OPTIONS = {
  encoding: 'utf8',
  timeout: 15_000,
  killSignal: 'SIGKILL',
  maxBuffer: 16 * 1024 * 1024,
} as const;

/**
 * Writes get their own bounds, and deliberately NOT SIGKILL: git traps SIGTERM
 * to remove `.git/index.lock` on its way out, and a signal it cannot catch
 * leaves that lock behind - every later git command in the user's store then
 * fails with "Another git process seems to be running", including the
 * best-effort unstage below. The timeout is also far longer, because a signed
 * commit can legitimately sit waiting on pinentry or a hardware key.
 */
export const GIT_WRITE_EXEC_OPTIONS = {
  encoding: 'utf8',
  timeout: 120_000,
  maxBuffer: 16 * 1024 * 1024,
} as const;

function execFileAsync(
  file: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
): Promise<{ stdout: string; stderr: string }> {
  const env = options.env ?? envWithoutGitRepoLocation();
  return rawExecFileAsync(file, args, { ...GIT_EXEC_OPTIONS, ...options, env });
}

/** Same as execFileAsync, for commands that modify the user's repository. */
function execGitWrite(
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
): Promise<{ stdout: string; stderr: string }> {
  const env = options.env ?? envWithoutGitRepoLocation();
  return rawExecFileAsync('git', args, { ...GIT_WRITE_EXEC_OPTIONS, ...options, env });
}

/**
 * Git mechanics for stores: repository detection, setup-time init and
 * commit, and the read-only facts doctor reports. Nothing here clones, pulls,
 * pushes, or syncs — setup-time `git init` plus one initial commit is the
 * entire write surface.
 */

function isSpawnNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
  );
}

export async function isGitRepositoryAtRoot(storeRoot: string): Promise<boolean> {
  try {
    const stat = await fs.stat(path.join(storeRoot, '.git'));
    return stat.isDirectory() || stat.isFile();
  } catch {
    return false;
  }
}

export async function initGitRepository(storeRoot: string): Promise<boolean> {
  if (await isGitRepositoryAtRoot(storeRoot)) {
    return false;
  }

  try {
    await execGitWrite(['init'], { cwd: storeRoot });
  } catch (error) {
    throw new StoreError(
      `Failed to initialize Git repository: ${error instanceof Error ? error.message : String(error)}`,
      'store_git_init_failed',
      {
        target: 'store.git',
        fix: 'Install Git or rerun setup with --no-init-git.',
      }
    );
  }

  return true;
}

/**
 * `git var` resolves identity exactly as `git commit` would (config, env vars,
 * auto-detection), so this fails precisely when the initial commit would.
 */
export async function assertGitCommitIdentity(probeCwd: string): Promise<void> {
  for (const identVar of ['GIT_COMMITTER_IDENT', 'GIT_AUTHOR_IDENT']) {
    try {
      await execFileAsync('git', ['var', identVar], { cwd: probeCwd });
    } catch (error) {
      if (isSpawnNotFoundError(error)) {
        throw new StoreError(
          'Git is not available, so setup cannot create the initial store commit.',
          'store_git_init_failed',
          {
            target: 'store.git',
            fix: 'Install Git or rerun setup with --no-init-git.',
          }
        );
      }

      throw new StoreError(
        'No usable Git commit identity is configured, so setup cannot create the initial store commit.',
        'store_git_identity_missing',
        {
          target: 'store.git',
          fix: 'Run git config --global user.name "Your Name" and git config --global user.email "you@example.com", or rerun setup with --no-init-git.',
        }
      );
    }
  }
}

/**
 * Index-preserving initial commit: the pathspec on `git commit` keeps files
 * the user had already staged out of setup's commit and leaves them staged.
 * Pathspecs may be files or directories.
 */
export async function commitStoreFiles(
  storeRoot: string,
  id: string,
  pathspecs: string[]
): Promise<boolean> {
  if (pathspecs.length === 0) {
    return false;
  }

  try {
    await execGitWrite(['add', '--', ...pathspecs], { cwd: storeRoot });
    await execGitWrite(
      ['commit', '-m', `Initialize OpenSpec store ${id}`, '--', ...pathspecs],
      { cwd: storeRoot }
    );
  } catch (error) {
    // Best-effort unstage so a failed commit (gpg signing, hooks) does not
    // leave setup's files in the user's index after rollback deletes them.
    await execGitWrite(['rm', '--cached', '-r', '-f', '-q', '--', ...pathspecs], {
      cwd: storeRoot,
    }).catch(() => undefined);

    throw new StoreError(
      `Failed to create the initial store commit: ${error instanceof Error ? error.message : String(error)}`,
      'store_git_commit_failed',
      {
        target: 'store.git',
        fix: 'Commit the created files manually, or rerun setup with --no-init-git.',
      }
    );
  }

  return true;
}

/**
 * A probe that hit a resource limit rather than an ordinary Git answer: the
 * command was killed by the timeout above, or its output exceeded maxBuffer.
 * Both produce the same `null` as "not a repository", so without this the CLI
 * would quietly stop reporting facts it is capable of reporting.
 */
export function isProbeResourceFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, killed, signal } = error as {
    code?: number | string;
    killed?: boolean;
    signal?: string | null;
  };
  return (
    code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ||
    code === 'ETIMEDOUT' ||
    (killed === true && signal === 'SIGKILL')
  );
}

async function gitProbe(
  storeRoot: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv } = {}
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', storeRoot, ...args], options);
    return stdout;
  } catch (error) {
    // "git is absent" and "this is not a repository" are expected answers and
    // stay silent; a probe that timed out or overflowed its buffer is a
    // degraded result the user should know about, since callers cannot tell
    // the two apart from the null alone.
    if (isProbeResourceFailure(error)) {
      process.emitWarning(
        `git ${args.join(' ')} did not complete in ${storeRoot}; store Git facts are unavailable for this run.`,
        'OpenSpecGitProbeWarning'
      );
    }
    return null;
  }
}

export async function gitHasCommits(storeRoot: string): Promise<boolean | null> {
  try {
    await execFileAsync('git', ['-C', storeRoot, 'rev-parse', '--verify', '--quiet', 'HEAD']);
    return true;
  } catch (error) {
    if (isSpawnNotFoundError(error)) return null;
    // Exit 1 = repo exists but HEAD has no commits. Anything else (exit 128:
    // corrupt or fake .git) is unknown, not "commitless".
    const exitCode = (error as { code?: number | string }).code;
    return exitCode === 1 ? false : null;
  }
}

export async function gitHasUncommittedChanges(storeRoot: string): Promise<boolean | null> {
  const stdout = await gitProbe(storeRoot, ['status', '--porcelain']);
  return stdout === null ? null : stdout.trim().length > 0;
}

export async function gitHasRemote(storeRoot: string): Promise<boolean | null> {
  const stdout = await gitProbe(storeRoot, ['remote']);
  return stdout === null ? null : stdout.trim().length > 0;
}

/**
 * Env vars that point git at a repository other than the one `-C` names.
 * Git sets some of them for hooks, so a CLI run from a hook inherits them.
 */
export const GIT_REPO_LOCATION_ENV_VARS = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
] as const;

/** A copy of `env` without {@link GIT_REPO_LOCATION_ENV_VARS}. */
export function envWithoutGitRepoLocation(
  env: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const clean = { ...env };
  for (const key of GIT_REPO_LOCATION_ENV_VARS) {
    delete clean[key];
  }
  return clean;
}

/**
 * The configured origin URL, read from local Git config only — never a
 * network touch. Null when there is no repository or no origin. Inherited
 * repository-location vars are dropped so the answer is always about
 * `storeRoot`: root selection runs this from wherever the CLI started,
 * including inside another repository's git hook.
 */
export async function gitOriginUrl(storeRoot: string): Promise<string | null> {
  const stdout = await gitProbe(storeRoot, ['remote', 'get-url', 'origin'], {
    env: envWithoutGitRepoLocation(),
  });
  const url = stdout?.trim();
  return url ? url : null;
}

/**
 * The repository name from an origin URL, with no host or `.git` suffix.
 * Handles the three common remote spellings:
 *
 * - `git@github.com:user/repo.git`
 * - `https://github.com/user/repo.git`
 * - `ssh://git@github.com/user/repo.git`
 *
 * Returns the last path segment, or `null` when the URL has no parseable name.
 */
export function repoNameFromGitUrl(url: string): string | null {
  const cleaned = url.trim().replace(/\.git\/?$/i, '');
  let path: string | null = null;

  // URL-like: scheme://host[/user/repo]. The `://` is required, so scp-like
  // `git@host:user/repo` (no scheme) never matches this branch.
  const urlLike = cleaned.match(/^[a-z][a-z0-9+.-]*:\/\/[^/]+(?:\/(.*))?$/i);
  if (urlLike) {
    path = urlLike[1] ?? null;
  } else {
    // scp-like: git@host:user/repo
    const scpLike = cleaned.match(/^(?:[\w.-]+@)?[\w.-]+:(.+)$/);
    path = scpLike ? scpLike[1] : null;
  }

  if (!path) return null;
  const segments = path.split('/').filter(Boolean);
  const last = segments[segments.length - 1];
  return last && last !== '.' && last !== '..' ? last : null;
}

export interface GitTrackingDrift {
  ahead: number;
  behind: number;
}

/**
 * Ahead/behind counts of HEAD against its configured upstream tracking
 * ref, read from local refs only — no fetch, no network. The comparison
 * is therefore against the current local upstream ref (typically last
 * updated by fetch, but it may be a local branch), not the live remote.
 * Null when there is no repository, no upstream, a detached HEAD, or Git
 * is unavailable: the absence of a comparison is not drift.
 */
export async function gitTrackingDrift(storeRoot: string): Promise<GitTrackingDrift | null> {
  const stdout = await gitProbe(storeRoot, [
    'rev-list',
    '--left-right',
    '--count',
    '@{upstream}...HEAD',
  ]);
  if (stdout === null) return null;
  const match = stdout.trim().match(/^(\d+)\s+(\d+)$/);
  if (!match) return null;
  // `--left-right` orders the counts by side of the `...`: left is @{upstream}
  // (commits we lack = behind), right is HEAD (commits upstream lacks = ahead).
  return { behind: Number(match[1]), ahead: Number(match[2]) };
}

export async function gitDirectoryHasTrackedFiles(
  storeRoot: string,
  relativeDir: string
): Promise<boolean | null> {
  const stdout = await gitProbe(storeRoot, ['ls-files', '--', relativeDir]);
  return stdout === null ? null : stdout.trim().length > 0;
}

export async function gitCommonDir(repoDir: string): Promise<string | null> {
  if (!(await isGitRepositoryAtRoot(repoDir))) {
    return null;
  }
  const stdout = await gitProbe(repoDir, ['rev-parse', '--git-common-dir']);
  const raw = stdout?.trim();
  if (!raw) return null;
  const resolved = path.isAbsolute(raw) ? raw : path.resolve(repoDir, raw);
  try {
    return FileSystemUtils.canonicalizeExistingPath(resolved);
  } catch {
    return resolved;
  }
}

export async function gitIsLinkedWorktree(repoRoot: string): Promise<boolean> {
  try {
    return (await fs.stat(path.join(repoRoot, '.git'))).isFile();
  } catch {
    return false;
  }
}

export async function gitCurrentBranch(repoDir: string): Promise<string | null> {
  if (!(await isGitRepositoryAtRoot(repoDir))) {
    return null;
  }
  const stdout = await gitProbe(repoDir, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const branch = stdout?.trim();
  return branch ? branch : null;
}

export async function gitTopLevel(dir: string): Promise<string | null> {
  const stdout = await gitProbe(dir, ['rev-parse', '--show-toplevel']);
  const raw = stdout?.trim();
  if (!raw) return null;
  try {
    return FileSystemUtils.canonicalizeExistingPath(raw);
  } catch {
    return path.resolve(raw);
  }
}

export interface GitWorktreeEntry {
  path: string;
  branch: string | null;
  isMain: boolean;
  isBare: boolean;
  isDetached: boolean;
}

function parseWorktreeTokens(tokens: string[]): GitWorktreeEntry[] {
  const entries: GitWorktreeEntry[] = [];
  let current: {
    rawPath: string;
    branch: string | null;
    isBare: boolean;
    isDetached: boolean;
  } | null = null;

  const flush = () => {
    if (!current) return;
    let normalizedPath = path.resolve(current.rawPath);
    try {
      normalizedPath = FileSystemUtils.canonicalizeExistingPath(current.rawPath);
    } catch {
      // Missing/prunable worktree path — keep resolved absolute path.
    }
    entries.push({
      path: normalizedPath,
      branch: current.branch,
      isMain: entries.length === 0,
      isBare: current.isBare,
      isDetached: current.isDetached,
    });
    current = null;
  };

  for (const token of tokens) {
    if (token === '') {
      flush();
      continue;
    }
    if (token.startsWith('worktree ')) {
      flush();
      current = {
        rawPath: token.slice('worktree '.length),
        branch: null,
        isBare: false,
        isDetached: false,
      };
      continue;
    }
    if (!current) continue;
    if (token.startsWith('branch ')) {
      const ref = token.slice('branch '.length);
      current.branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref;
    } else if (token === 'bare') {
      current.isBare = true;
    } else if (token === 'detached') {
      current.isDetached = true;
    }
  }
  flush();

  return entries;
}

/**
 * Pure read-only enumeration of Git worktrees for the repository rooted at `repoDir`.
 * Uses `--porcelain -z` (with newline `--porcelain` fallback for older Git) and
 * scrubs inherited `GIT_DIR`/`GIT_WORK_TREE` vars. Never modifies Git state.
 */
export async function gitWorktrees(repoDir: string): Promise<GitWorktreeEntry[]> {
  if (!(await isGitRepositoryAtRoot(repoDir))) {
    return [];
  }
  const nulOutput = await gitProbe(repoDir, ['worktree', 'list', '--porcelain', '-z']);
  if (nulOutput !== null) {
    return parseWorktreeTokens(nulOutput.split('\0'));
  }
  const lineOutput = await gitProbe(repoDir, ['worktree', 'list', '--porcelain']);
  if (lineOutput !== null) {
    return parseWorktreeTokens(lineOutput.split(/\r?\n/));
  }
  return [];
}
