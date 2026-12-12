/**
 * Downloads commits of preset collections, using the user's own Git so that
 * their credentials work. Nothing here prompts, and nothing a repo contains
 * runs: no hooks, submodules or Git LFS.
 */

import { execFile } from 'node:child_process';
import * as path from 'node:path';
import { promisify } from 'node:util';

import { envWithoutGitRepoLocation } from '../store/git.js';

const execFileAsync = promisify(execFile);

/** How long one Git command can take. */
export const GIT_TIME_LIMIT_MS = 120_000;

/** Runs Git, and returns what it prints. Replaced in tests. */
export type RunGit = (
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeout: number }
) => Promise<string>;

export type GitFailure =
  | 'not-installed'
  | 'timed-out'
  | 'offline'
  | 'no-such-commit'
  | 'other';

export class GitError extends Error {
  constructor(
    readonly failure: GitFailure,
    message: string
  ) {
    super(message);
    this.name = 'GitError';
  }
}

// -----------------------------------------------------------------------------
// Repository URLs
// -----------------------------------------------------------------------------

/**
 * Says what's wrong with a repo URL, and how to fix it. Returns null if
 * OpenSpec can download from it. Neither text includes the URL, which might
 * contain a password.
 */
export function repoUrlProblem(url: string): { problem: string; fix: string } | null {
  const notAllowed = {
    problem: 'needs an HTTPS or SSH URL in repo.',
    fix: 'Use a URL like https://github.com/acme/presets or git@github.com:acme/presets.git. For a local folder, use path instead.',
  };
  // Git would read a leading "-" as an option.
  if (url.startsWith('-') || /[\s\\\x00-\x1f\x7f]/.test(url)) {
    return notAllowed;
  }

  const withScheme = /^([a-z]+):\/\/([^/?#]*)/i.exec(url);
  if (withScheme) {
    const [, scheme, authority] = withScheme;
    const at = authority.lastIndexOf('@');
    const user = at === -1 ? null : authority.slice(0, at);
    const host = authority.slice(at + 1);
    if (scheme.toLowerCase() === 'https') {
      return user !== null
        ? {
            problem: 'has a username or password in its repo URL.',
            fix: 'Remove the @ and everything between it and https://.',
          }
        : scheme === 'https' && isHost(host)
          ? null
          : notAllowed;
    }
    if (scheme.toLowerCase() === 'ssh') {
      return user?.includes(':')
        ? sshPassword
        : scheme === 'ssh' && isHost(host) && !user?.startsWith('-')
          ? null
          : notAllowed;
    }
    return notAllowed;
  }

  // The short form of an SSH URL, like git@github.com:acme/presets.git. A
  // one-letter host is a Windows drive, and "::" runs one of Git's helpers.
  const short = /^(?:([\w.-]+)@)?([\w.-]{2,}):(?!:|\/\/)(.+)$/.exec(url);
  if (!short) {
    return notAllowed;
  }
  const [, , host, repoPath] = short;
  if (/^[^/]*@/.test(repoPath)) {
    return sshPassword;
  }
  return isHost(host) ? null : notAllowed;
}

const sshPassword = {
  problem: 'has a password in its repo URL.',
  fix: 'Remove the password: the part between the : and the @, and the : itself.',
};

function isHost(host: string): boolean {
  return host.length > 0 && !host.startsWith('-');
}

// -----------------------------------------------------------------------------
// Downloads
// -----------------------------------------------------------------------------

/**
 * Downloads the files of one commit into an empty folder, along with a `.git`
 * folder. The URL must have passed `repoUrlProblem`.
 *
 * @throws GitError
 */
export async function downloadCommit(
  repo: string,
  sha: string,
  dir: string,
  run: RunGit = runGit
): Promise<void> {
  const git = await configuredGit(repo, dir, run);
  await git([
    'init',
    '--quiet',
    '--template=',
    ...(sha.length === 64 ? ['--object-format=sha256'] : []),
  ]);
  try {
    await git(['fetch', ...FETCH_OPTIONS, '--depth=1', '--', repo, sha]);
  } catch (error) {
    if (!(error instanceof GitError) || error.failure !== 'no-such-commit') {
      throw error;
    }
    // Some hosts refuse to send a commit that isn't the tip of a branch.
    await git([
      'fetch',
      ...FETCH_OPTIONS,
      '--',
      repo,
      '+refs/heads/*:refs/remotes/origin/*',
      '+refs/tags/*:refs/tags/*',
    ]);
    await git(['cat-file', '-e', `${sha}^{commit}`]).catch(() => {
      throw error;
    });
  }
  await git(['checkout', '--quiet', '--detach', sha]);
}

/**
 * The latest commit on a repo's default branch.
 *
 * @throws GitError
 */
export async function findLatestCommit(
  repo: string,
  cwd: string,
  run: RunGit = runGit
): Promise<string> {
  const git = await configuredGit(repo, cwd, run);
  const sha = /^([0-9a-f]{40,64})\s+HEAD$/m.exec(await git(['ls-remote', '--', repo, 'HEAD']))?.[1];
  if (!sha) {
    throw new GitError('other', "it has no commits on its default branch");
  }
  return sha;
}

/** The differences between two folders inside `cwd`, as `git diff` shows them. */
export async function diffFolders(cwd: string, before: string, after: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        ...['core.autocrlf=false', 'core.fsmonitor=false'].flatMap((config) => ['-c', config]),
        'diff',
        '--no-index',
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        '--no-prefix',
        before,
        after,
      ],
      {
        cwd,
        env: { ...envWithoutGitRepoLocation(), LC_ALL: 'C' },
        timeout: GIT_TIME_LIMIT_MS,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
      }
    );
    return stdout;
  } catch (error) {
    const { code, stdout } = error as { code?: number | string; stdout?: string };
    if (code === 1 && stdout) {
      return stdout; // Git exits with 1 when it finds differences.
    }
    throw toGitError(error);
  }
}

const FETCH_OPTIONS = ['--quiet', '--no-tags', '--no-recurse-submodules'];

/** Returns a function that runs Git in a folder, with the settings every call needs. */
async function configuredGit(
  repo: string,
  cwd: string,
  run: RunGit
): Promise<(args: string[]) => Promise<string>> {
  const env: NodeJS.ProcessEnv = {
    ...envWithoutGitRepoLocation(),
    // Fail rather than ask for a username or password.
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_ASKPASS: '',
    // Also covers redirects, and URLs that the user's Git config rewrites.
    GIT_ALLOW_PROTOCOL: 'https:ssh',
    GIT_LFS_SKIP_SMUDGE: '1',
    // Errors are recognized by their English text.
    LC_ALL: 'C',
    LANGUAGE: 'C',
  };
  const config = {
    'core.askPass': '', // Also turns off SSH_ASKPASS, which Git tries after it.
    'core.hooksPath': path.join(cwd, '.git', 'hooks'), // Never created, so it's empty.
    'core.fsmonitor': 'false',
    'submodule.recurse': 'false',
    // The same files on every machine.
    'core.autocrlf': 'false',
    'core.eol': 'lf',
    'core.longpaths': 'true',
    // No background processes, which could still be using the folder.
    'gc.auto': '0',
    'maintenance.auto': 'false',
  };
  const configArgs = Object.entries(config).flatMap(([key, value]) => ['-c', `${key}=${value}`]);
  const options = { cwd, env, timeout: GIT_TIME_LIMIT_MS };

  if (!repo.startsWith('https://')) {
    const configured =
      env.GIT_SSH_COMMAND ||
      (await run(['config', '--get', 'core.sshCommand'], options).catch(() => '')).trim();
    env.GIT_SSH_COMMAND = sshWithoutPrompts(configured, env.GIT_SSH);
  }
  return (args) => run([...configArgs, ...args], options);
}

/** The user's SSH command, set to fail rather than ask for a password. */
function sshWithoutPrompts(command: string, program: string | undefined): string {
  const ssh = command || (program ? `'${program.replace(/'/g, `'\\''`)}'` : 'ssh');
  return /plink/i.test(ssh) ? `${ssh} -batch` : `${ssh} -o BatchMode=yes`;
}

const runGit: RunGit = async (args, options) => {
  try {
    const { stdout } = await execFileAsync('git', args, {
      ...options,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  } catch (error) {
    throw toGitError(error);
  }
};

/** Turns a failed Git command into a GitError. */
export function toGitError(error: unknown): GitError {
  const { code, killed, stderr = '' } = error as {
    code?: number | string;
    killed?: boolean;
    stderr?: string;
  };
  if (code === 'ENOENT') {
    return new GitError('not-installed', "Git isn't installed.");
  }
  if (killed) {
    return new GitError('timed-out', 'It took too long.');
  }
  const reason = gitReason(stderr) || (error instanceof Error ? error.message.split('\n')[0] : '');
  if (OFFLINE.test(stderr)) {
    return new GitError('offline', reason);
  }
  return new GitError(NO_SUCH_COMMIT.test(stderr) ? 'no-such-commit' : 'other', reason);
}

const OFFLINE =
  /could not resolve (?:host|proxy)|name resolution|failed to connect|couldn't connect|connection (?:refused|timed out|reset)|network is (?:unreachable|down)|no route to host|operation (?:timed out|not permitted)|connect tunnel failed|proxy connect aborted/i;
const NO_SUCH_COMMIT =
  /not our ref|unadvertised object|couldn't find remote ref|no such remote ref|did not send all necessary objects/i;

/** The line of Git's output that says what went wrong, without any password in it. */
function gitReason(stderr: string): string {
  const lines = stderr
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const line =
    lines.find((text) => /permission denied|host key verification failed/i.test(text)) ??
    lines.find((text) => /^(?:fatal|error)/i.test(text)) ??
    lines.at(-1) ??
    '';
  return line
    .replace(/^(?:fatal|error):\s*/i, '')
    .replace(/:\/\/[^/@\s']*@/g, '://')
    .replace(/\.$/, '')
    .slice(0, 300);
}
