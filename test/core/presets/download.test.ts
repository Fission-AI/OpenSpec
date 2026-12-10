import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { getGlobalDataDir } from '../../../src/core/global-config.js';
import {
  getLatestCommit,
  getPresetCollection,
  moveIntoPlace,
  presetCollectionDir,
} from '../../../src/core/presets/download.js';
import { PresetError } from '../../../src/core/presets/errors.js';
import { GitError, type GitFailure } from '../../../src/core/presets/git.js';
import { FakeGitHost } from '../../helpers/fake-git-host.js';
import { cleanupTempPath } from '../../helpers/temp-cleanup.js';

const SHA = '3f9c2e1a7b5d4c0e9f8a1b2c3d4e5f6a7b8c9d0e';
const HTTPS = 'https://github.com/acme/presets';

describe('downloading preset collections', () => {
  let tempDir: string;
  let host: FakeGitHost;
  let repo: string;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-download-')));
    host = new FakeGitHost(path.join(tempDir, 'host'));
    repo = host.url('acme/presets');
    vi.stubEnv('XDG_DATA_HOME', path.join(tempDir, 'data'));
    for (const [key, value] of Object.entries(host.env)) {
      vi.stubEnv(key, value);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    cleanupTempPath(tempDir);
  });

  const fail = (failure: Parameters<FakeGitHost['fail']>[0]) => {
    host.fail(failure);
    vi.stubEnv('FAKE_SSH_FAILURE', host.env.FAKE_SSH_FAILURE);
  };
  const problem = async (promise: Promise<unknown>): Promise<PresetError['diagnostic']> => {
    const error = await promise.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PresetError);
    return (error as PresetError).diagnostic;
  };
  /** Everything in the data directory that's not finished. */
  const leftovers = (dir: string) => fs.readdirSync(path.dirname(dir)).filter((n) => n.startsWith('.'));

  it('keeps each commit in its own folder in the data directory', () => {
    const dir = presetCollectionDir(HTTPS, SHA);
    expect(path.relative(getGlobalDataDir(), dir)).toMatch(
      /^presets[\\/]presets-[0-9a-f]{12}[\\/][0-9a-f]{40}$/
    );
    expect(presetCollectionDir('https://github.com/other/presets', SHA)).not.toBe(dir);
    expect(presetCollectionDir(HTTPS, SHA.replace('3', '4'))).not.toBe(dir);
  });

  it('downloads a commit once', async () => {
    const sha = host.commit('acme/presets', { 'presets/a.yaml': 'schema: spec-driven\n' });
    const onDownload = vi.fn();
    const dir = await getPresetCollection(repo, sha, { onDownload });
    expect(dir).toBe(presetCollectionDir(repo, sha));
    expect(fs.readdirSync(dir)).toEqual(['presets']);
    expect(leftovers(dir)).toEqual([]);

    const { connections } = host;
    fail('offline');
    expect(await getPresetCollection(repo, sha, { onDownload })).toBe(dir);
    expect(host.connections).toBe(connections);
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it('keeps several commits of one repo', async () => {
    const first = host.commit('acme/presets', { 'presets/a.yaml': 'first\n' });
    const second = host.commit('acme/presets', { 'presets/a.yaml': 'second\n' });
    for (const [sha, content] of [[first, 'first\n'], [second, 'second\n']]) {
      const dir = await getPresetCollection(repo, sha);
      expect(fs.readFileSync(path.join(dir, 'presets', 'a.yaml'), 'utf-8')).toBe(content);
    }
  });

  it('finds the latest commit on the default branch', async () => {
    host.commit('acme/presets', { 'a.txt': 'a' });
    const latest = host.commit('acme/presets', { 'a.txt': 'b' });
    expect(await getLatestCommit(repo)).toBe(latest);
    expect(fs.readdirSync(path.join(getGlobalDataDir(), 'presets'))).toEqual([]);
  });

  it('gives the same files on every machine, whatever Git is set to do with line endings', async () => {
    const config = path.join(tempDir, 'gitconfig');
    fs.writeFileSync(config, '[core]\n\tautocrlf = true\n\teol = crlf\n');
    const sha = host.commit('acme/presets', {
      '.gitattributes': '* text=auto\n',
      'presets/a.yaml': 'schema: spec-driven\ncontext: a\n',
    });
    vi.stubEnv('GIT_CONFIG_GLOBAL', config);
    const dir = await getPresetCollection(repo, sha);
    expect(fs.readFileSync(path.join(dir, 'presets', 'a.yaml'), 'utf-8')).toBe(
      'schema: spec-driven\ncontext: a\n'
    );
  });

  it('downloads files with long paths', async () => {
    const name = [...Array(3).fill('long-folder-name-'.repeat(5)), 'template.md'].join('/');
    const sha = host.commit('acme/presets', { [name]: 'x' });
    const dir = await getPresetCollection(repo, sha);
    const file = path.join(dir, ...name.split('/'));
    expect(file.length).toBeGreaterThan(260);
    expect(fs.readFileSync(file, 'utf-8')).toBe('x');
  });

  it("doesn't run the user's hooks", async () => {
    const hooks = path.join(tempDir, 'hooks');
    const ran = path.join(tempDir, 'ran');
    fs.mkdirSync(hooks);
    fs.writeFileSync(
      path.join(hooks, 'post-checkout'),
      `#!/bin/sh\ntouch '${ran.replace(/\\/g, '/')}'\n`,
      { mode: 0o755 }
    );
    const config = path.join(tempDir, 'gitconfig');
    fs.writeFileSync(config, `[core]\n\thooksPath = ${hooks.replace(/\\/g, '/')}\n`);
    const sha = host.commit('acme/presets', { 'a.txt': 'a' });
    vi.stubEnv('GIT_CONFIG_GLOBAL', config);
    await getPresetCollection(repo, sha);
    expect(fs.existsSync(ran)).toBe(false);
  });

  describe('that are incomplete', () => {
    it('are not used', async () => {
      const sha = host.commit('acme/presets', { 'a.txt': 'a' });
      const dir = presetCollectionDir(repo, sha);
      const interrupted = getPresetCollection(repo, sha, {
        download: async (_repo, _sha, temp) => {
          fs.writeFileSync(path.join(temp, 'half.txt'), 'x');
          throw new GitError('other', 'interrupted');
        },
      });
      await expect(interrupted).rejects.toThrow('interrupted');
      expect(fs.existsSync(dir)).toBe(false);
      expect(leftovers(dir)).toEqual([]);

      // A command that was killed can't tidy up.
      fs.mkdirSync(path.join(path.dirname(dir), '.tmp-killed'));
      await getPresetCollection(repo, sha);
      expect(fs.readdirSync(dir)).toEqual(['a.txt']);
    });

    it('are not used by a second command that needs them at the same time', async () => {
      const sha = host.commit('acme/presets', { 'a.txt': 'a', 'b/c.txt': 'c' });
      const dirs = await Promise.all([1, 2, 3].map(() => getPresetCollection(repo, sha)));
      expect(new Set(dirs).size).toBe(1);
      expect(fs.readdirSync(dirs[0]).sort()).toEqual(['a.txt', 'b']);
      expect(leftovers(dirs[0])).toEqual([]);
    });
  });

  describe('moveIntoPlace', () => {
    const busy = (code: string) => Object.assign(new Error(code), { code });

    it.each(['EPERM', 'EACCES', 'EBUSY'])('tries again after %s', async (code) => {
      const rename = vi.fn().mockRejectedValueOnce(busy(code)).mockResolvedValueOnce(undefined);
      await moveIntoPlace('from', path.join(tempDir, 'to'), rename);
      expect(rename).toHaveBeenCalledTimes(2);
    });

    it('stops on another error', async () => {
      const rename = vi.fn().mockRejectedValue(busy('ENOSPC'));
      await expect(moveIntoPlace('from', path.join(tempDir, 'to'), rename)).rejects.toThrow('ENOSPC');
      expect(rename).toHaveBeenCalledTimes(1);
    });

    it.each(['EPERM', 'ENOTEMPTY'])('uses the copy that got there first (%s)', async (code) => {
      const rename = vi.fn().mockRejectedValue(busy(code));
      fs.mkdirSync(path.join(tempDir, 'to'));
      await moveIntoPlace('from', path.join(tempDir, 'to'), rename);
      expect(rename).toHaveBeenCalledTimes(1);
    });
  });

  describe('errors', () => {
    it('say the machine is offline', async () => {
      fail('offline');
      const { code, message, fix } = await problem(getPresetCollection(repo, SHA));
      expect(code).toBe('preset_download_failed');
      expect(message).toContain(repo);
      expect(message).toContain("can't reach its git host");
      expect(fix).toContain('openspec list');
      expect(fix).toContain('replace repo and sha with path');
    });

    it('say the user has no access', async () => {
      fail('denied');
      const { code, message } = await problem(getPresetCollection(repo, SHA));
      expect(code).toBe('preset_download_failed');
      expect(message).toContain(repo);
      expect(message).toContain('Permission denied (publickey)');
    });

    it("say the commit doesn't exist", async () => {
      host.commit('acme/presets', { 'a.txt': 'a' });
      const { code, message, fix } = await problem(getPresetCollection(repo, SHA));
      expect(code).toBe('preset_commit_missing');
      expect(message).toContain(repo);
      expect(message).toContain(SHA);
      expect(fix).toContain('openspec preset update');
    });

    it("say the repo doesn't exist", async () => {
      const { code, message } = await problem(getLatestCommit(repo));
      expect(code).toBe('preset_download_failed');
      expect(message).toContain(repo);
    });

    it.each<[GitFailure, RegExp, RegExp]>([
      ['not-installed', /Git isn't installed/, /Install Git/],
      ['timed-out', /timed out after 2 minutes/, /Try again/],
    ])('say %s', async (failure, message, fix) => {
      const error = await problem(
        getPresetCollection(repo, SHA, {
          download: async () => {
            throw new GitError(failure, '');
          },
        })
      );
      expect(error.message).toContain(repo);
      expect(error.message).toMatch(message);
      expect(error.fix).toMatch(fix);
    });

    it("say the data directory can't be written", async () => {
      const { code, message, fix } = await problem(
        getPresetCollection(repo, SHA, {
          download: async () => {
            throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
          },
        })
      );
      expect(code).toBe('preset_download_failed');
      expect(message).toContain(getGlobalDataDir());
      expect(fix).toContain('such as your own terminal');
    });
  });
});
