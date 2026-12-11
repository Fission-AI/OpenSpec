import { afterEach, describe, expect, it, vi } from 'vitest';
import * as path from 'node:path';

import { PresetError } from '../../../src/core/presets/errors.js';
import {
  downloadCommit,
  findLatestCommit,
  GitError,
  GIT_TIME_LIMIT_MS,
  repoUrlProblem,
  toGitError,
  type RunGit,
} from '../../../src/core/presets/git.js';
import { parsePresetLinks } from '../../../src/core/presets/links.js';

const SHA = '3f9c2e1a7b5d4c0e9f8a1b2c3d4e5f6a7b8c9d0e';
const HTTPS = 'https://github.com/acme/presets';
const SSH = 'git@github.com:acme/presets.git';
const DIR = path.resolve('download');

describe('repoUrlProblem', () => {
  it.each([
    HTTPS,
    `${HTTPS}.git`,
    'https://git.acme.dev:8443/team/presets',
    'https://dev.azure.com/acme/My%20Project/_git/presets',
    SSH,
    'git.acme.dev:presets.git',
    'ssh://git@github.com/acme/presets.git',
    'ssh://github.com/acme/presets',
    'ssh://git@git.acme.dev:2222/acme/presets',
  ])('allows %s', (url) => {
    expect(repoUrlProblem(url)).toBeNull();
  });

  it.each([
    'http://github.com/acme/presets',
    'git://github.com/acme/presets',
    'file:///Users/you/presets',
    'ext::sh -c whoami',
    'ext::whoami',
    'https::http://github.com/acme/presets',
    '/Users/you/presets',
    '../presets',
    'C:\\Users\\you\\presets',
    'C:/Users/you/presets',
    '--upload-pack=whoami',
    '-oProxyCommand=whoami:presets',
    'ssh://-oProxyCommand=whoami/presets',
    'ssh://-oProxyCommand=whoami@github.com/presets',
    'git@-oProxyCommand=whoami:presets',
    'https://',
    'https:///acme/presets',
    'https://github.com/acme/my presets',
    'https://github.com/acme/presets\u001b[31m',
    'github.com/acme/presets',
    'presets',
  ])('refuses %s', (url) => {
    expect(repoUrlProblem(url)?.problem).toBe('needs an HTTPS or SSH URL in repo.');
  });

  it.each([
    'https://user@github.com/acme/presets',
    'https://s3cret@github.com/acme/presets',
    'https://user:s3cret@github.com/acme/presets',
    'https://user:s3cr@et@github.com/acme/presets',
    'HTTPS://user:s3cret@github.com/acme/presets',
    'https://@github.com/acme/presets',
  ])('refuses the username or password in %s', (url) => {
    const problem = repoUrlProblem(url);
    expect(problem?.problem).toBe('has a username or password in its repo URL.');
    expect(problem?.fix).toBe('Remove the @ and everything between it and https://.');
  });

  it.each([
    'ssh://git:s3cret@github.com/acme/presets',
    'SSH://git:s3cret@github.com/acme/presets',
    'git:s3cret@github.com:acme/presets.git',
  ])('refuses the password in %s', (url) => {
    const problem = repoUrlProblem(url);
    expect(problem?.problem).toBe('has a password in its repo URL.');
    expect(problem?.fix).toContain('Remove the password');
  });

  it.each([
    'https://s3cret@github.com/acme/presets',
    'ssh://git:s3cret@github.com/acme/presets',
    'http://user:s3cret@github.com/acme/presets',
  ])('keeps %s out of config errors', (repo) => {
    // Each has a second problem, whose error might name the URL.
    for (const entries of [
      [{ repo, use: ['a'] }],
      [{ repo, sha: SHA, use: [] }],
      [{ path: '/presets', use: ['a'] }, { repo, sha: SHA, use: ['a'] }],
      [{ repo, path: '/presets', use: ['a'] }],
    ]) {
      let error: unknown;
      try {
        parsePresetLinks(entries, 'config.yaml');
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(PresetError);
      expect(JSON.stringify((error as PresetError).diagnostic)).not.toContain('s3cret');
    }
  });
});

describe('running Git', () => {
  afterEach(() => vi.unstubAllEnvs());

  /** Records every call. `answer` can fail a call, or return its output. */
  function fakeGit(answer: (command: string, args: string[]) => string | void = () => {}) {
    const calls: Array<{ command: string; args: string[]; options: Parameters<RunGit>[1] }> = [];
    const run: RunGit = async (args, options) => {
      const plain = args.filter((arg, index) => arg !== '-c' && args[index - 1] !== '-c');
      calls.push({ command: plain[0], args, options });
      return answer(plain[0], plain) ?? '';
    };
    return { calls, run };
  }
  const noCommit = new GitError('no-such-commit', 'not our ref');

  it('fetches only one commit', async () => {
    const { calls, run } = fakeGit();
    await downloadCommit(HTTPS, SHA, DIR, run);
    expect(calls.map(({ command }) => command)).toEqual(['init', 'fetch', 'checkout']);
    expect(calls[1].args).toEqual(
      expect.arrayContaining(['--depth=1', '--no-recurse-submodules', '--', HTTPS, SHA])
    );
    // Nothing after "--" can be read as an option.
    expect(calls[1].args.slice(-3)).toEqual(['--', HTTPS, SHA]);
  });

  it('runs without prompts, hooks, submodules, Git LFS or other kinds of URL', async () => {
    vi.stubEnv('GIT_DIR', '/elsewhere/.git');
    vi.stubEnv('GIT_WORK_TREE', '/elsewhere');
    vi.stubEnv('GIT_ALLOW_PROTOCOL', 'file:ext');
    vi.stubEnv('GIT_ASKPASS', '/opt/ask');
    const { calls, run } = fakeGit();
    await downloadCommit(HTTPS, SHA, DIR, run);
    expect(calls.length).toBeGreaterThan(0);
    for (const { args, options } of calls) {
      expect(options.cwd).toBe(DIR);
      expect(options.timeout).toBe(GIT_TIME_LIMIT_MS);
      expect(options.env).toMatchObject({
        GIT_TERMINAL_PROMPT: '0',
        GCM_INTERACTIVE: 'never',
        GIT_ASKPASS: '',
        GIT_ALLOW_PROTOCOL: 'https:ssh',
        GIT_LFS_SKIP_SMUDGE: '1',
      });
      expect(options.env).not.toHaveProperty('GIT_DIR');
      expect(options.env).not.toHaveProperty('GIT_WORK_TREE');
      expect(args).toEqual(
        expect.arrayContaining([
          `core.hooksPath=${path.join(DIR, '.git', 'hooks')}`,
          'core.askPass=',
          'submodule.recurse=false',
          'core.autocrlf=false',
          'core.eol=lf',
          'core.longpaths=true',
        ])
      );
    }
  });

  it.each<[string, Record<string, string>, string, string]>([
    ['by default', {}, '', 'ssh -o BatchMode=yes'],
    ['with GIT_SSH_COMMAND', { GIT_SSH_COMMAND: 'ssh -i key' }, 'other', 'ssh -i key -o BatchMode=yes'],
    ['with core.sshCommand', {}, 'ssh -i key\n', 'ssh -i key -o BatchMode=yes'],
    ['with GIT_SSH', { GIT_SSH: '/opt/my ssh' }, '', "'/opt/my ssh' -o BatchMode=yes"],
    ['with PuTTY', { GIT_SSH: 'C:\\PuTTY\\plink.exe' }, '', "'C:\\PuTTY\\plink.exe' -batch"],
  ])('stops SSH from prompting %s', async (_, env, sshCommand, expected) => {
    vi.stubEnv('GIT_SSH_COMMAND', '');
    vi.stubEnv('GIT_SSH', '');
    for (const [key, value] of Object.entries(env)) {
      vi.stubEnv(key, value);
    }
    const { calls, run } = fakeGit((command) => {
      if (command === 'config') return sshCommand;
    });
    await downloadCommit(SSH, SHA, DIR, run);
    const fetch = calls.find(({ command }) => command === 'fetch');
    expect(fetch?.options.env.GIT_SSH_COMMAND).toBe(expected);
  });

  it('fetches everything if the host refuses to send one commit', async () => {
    let fetches = 0;
    const { calls, run } = fakeGit((command) => {
      if (command === 'fetch' && ++fetches === 1) throw noCommit;
    });
    await downloadCommit(HTTPS, SHA, DIR, run);
    expect(calls.map(({ command }) => command)).toEqual([
      'init', 'fetch', 'fetch', 'cat-file', 'checkout',
    ]);
    expect(calls[2].args).not.toContain('--depth=1');
  });

  it('says if the commit does not exist', async () => {
    let fetches = 0;
    const { run } = fakeGit((command) => {
      if (command === 'fetch' && ++fetches === 1) throw noCommit;
      if (command === 'cat-file') throw new GitError('other', 'bad object');
    });
    await expect(downloadCommit(HTTPS, SHA, DIR, run)).rejects.toBe(noCommit);
  });

  it('finds the latest commit on the default branch', async () => {
    const { calls, run } = fakeGit(() => `${SHA}\tHEAD\n`);
    await expect(findLatestCommit(HTTPS, DIR, run)).resolves.toBe(SHA);
    expect(calls[0].args.slice(-4)).toEqual(['ls-remote', '--', HTTPS, 'HEAD']);
    await expect(findLatestCommit(HTTPS, DIR, fakeGit().run)).rejects.toThrow('no commits');
  });
});

describe('toGitError', () => {
  it.each<[string, object, string]>([
    ['Git is missing', { code: 'ENOENT' }, 'not-installed'],
    ['the time limit is reached', { killed: true, stderr: '' }, 'timed-out'],
    [
      "the host can't be found",
      { stderr: "fatal: unable to access 'https://github.com/acme/presets/': Could not resolve host: github.com" },
      'offline',
    ],
    ["SSH can't find the host", { stderr: 'ssh: Could not resolve hostname github.com: nodename nor servname provided\nfatal: Could not read from remote repository.' }, 'offline'],
    ['a proxy blocks it', { stderr: "fatal: unable to access 'https://github.com/': CONNECT tunnel failed, response 403" }, 'offline'],
    ['the commit is missing', { stderr: `fatal: remote error: upload-pack: not our ref ${SHA}` }, 'no-such-commit'],
    ['the commit is refused', { stderr: `error: Server does not allow request for unadvertised object ${SHA}` }, 'no-such-commit'],
    ['a password is needed', { stderr: "fatal: could not read Username for 'https://github.com': terminal prompts disabled" }, 'other'],
  ])('recognizes when %s', (_, error, failure) => {
    expect(toGitError(error).failure).toBe(failure);
  });

  it('gives the reason without any password', () => {
    expect(
      toGitError({
        stderr: "Cloning...\nfatal: unable to access 'https://user:s3cret@github.com/acme/': 403\n",
      }).message
    ).toBe("unable to access 'https://github.com/acme/': 403");
    expect(
      toGitError({
        stderr: 'git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.\n',
      }).message
    ).toBe('git@github.com: Permission denied (publickey)');
  });
});
