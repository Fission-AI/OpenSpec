import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'yaml';

import { updatePresets } from '../../src/core/presets/update.js';
import { FakeGitHost } from '../helpers/fake-git-host.js';
import { createOpenSpecRoot } from '../helpers/openspec-fixtures.js';
import { presetsYaml, schemaYaml, writePreset } from '../helpers/presets.js';
import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import { cleanupTempPath } from '../helpers/temp-cleanup.js';

const GONE = '3f9c2e1a7b5d4c0e9f8a1b2c3d4e5f6a7b8c9d0e';
const PRESET = 'schema: spec-driven\n';

describe('openspec preset update', { timeout: 30_000 }, () => {
  let tempDir: string;
  let root: string;
  let host: FakeGitHost;
  let repo: string;
  let otherRepo: string;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-preset-update-'))
    );
    root = path.join(tempDir, 'app');
    createOpenSpecRoot(root);
    host = new FakeGitHost(path.join(tempDir, 'host'));
    repo = host.url('acme/presets');
    otherRepo = host.url('other/presets');
  });

  afterEach(() => cleanupTempPath(tempDir));

  const run = (args: string[]): Promise<RunCLIResult> =>
    runCLI(args, {
      cwd: root,
      env: {
        ...host.env,
        XDG_DATA_HOME: path.join(tempDir, 'data'),
        XDG_CONFIG_HOME: path.join(tempDir, 'config'),
      },
    });
  const commit = (files: Record<string, string | null>, name = 'acme/presets') =>
    host.commit(name, files);
  const configPath = () => path.join(root, 'openspec', 'config.yaml');
  const config = () => fs.readFileSync(configPath(), 'utf-8');
  const configure = (text: string) => fs.writeFileSync(configPath(), text);
  const link = (sha: string, ...use: string[]) =>
    configure(presetsYaml([{ repo, sha, use: use.length > 0 ? use : ['strict'] }]));
  const links = () => parse(config()).presets;

  const succeeds = async (...args: string[]): Promise<string> => {
    const result = await run(['preset', 'update', ...args]);
    expect(result.exitCode, result.stderr).toBe(0);
    return result.stdout;
  };
  /** Runs a command that must fail, and returns its error. */
  const fails = async (...args: string[]): Promise<string> => {
    const before = config();
    const result = await run(['preset', 'update', ...args]);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/^(?:Downloading .*\n)*Error: .*\nFix: /);
    expect(config()).toBe(before);
    return result.stderr;
  };

  it('updates one repo', async () => {
    const otherSha = commit({ 'presets/other.yaml': PRESET }, 'other/presets');
    const sha = commit({ 'presets/strict.yaml': PRESET });
    configure(
      presetsYaml([
        { repo: otherRepo, sha: otherSha, use: ['other'] },
        { repo, sha, use: ['strict'] },
      ])
    );
    commit({ 'presets/other.yaml': `${PRESET}context: Hi\n` }, 'other/presets');
    const latest = commit({ 'presets/strict.yaml': `${PRESET}context: Hi\n` });

    expect(await succeeds(repo.replace(/\.git$/, ''))).not.toContain(otherRepo);
    expect(links()).toEqual([
      { repo: otherRepo, sha: otherSha, use: ['other'] },
      { repo, sha: latest, use: ['strict'] },
    ]);
  });

  it('updates every repo, and leaves local folders as they are', async () => {
    const folder = { path: path.join(tempDir, 'gone'), use: ['local'] };
    configure(
      presetsYaml([
        { repo, sha: commit({ 'presets/strict.yaml': PRESET }), use: ['strict'] },
        folder,
        {
          repo: otherRepo,
          sha: commit({ 'presets/other.yaml': PRESET }, 'other/presets'),
          use: ['other'],
        },
      ])
    );
    const latest = commit({});
    const otherLatest = commit({}, 'other/presets');

    const output = await succeeds();
    expect(output).toContain(`Updated ${repo}\n`);
    expect(output).toContain(`Updated ${otherRepo}\n`);
    expect(links()).toEqual([
      { repo, sha: latest, use: ['strict'] },
      folder,
      { repo: otherRepo, sha: otherLatest, use: ['other'] },
    ]);
  });

  it('keeps the rest of config.yaml as it was', async () => {
    const sha = commit({ 'presets/strict.yaml': PRESET });
    const before = `# Ours\nschema: spec-driven   # default\npresets:\n  # Theirs\n  - repo: ${repo}\n    sha: ${sha} # pinned\n    use:\n      - strict # why\ncontext: >\n  folded\n  text\n`;
    configure(before);
    const latest = commit({});
    await succeeds();
    expect(config()).toBe(before.replace(sha, latest));
  });

  describe('shows what changed', () => {
    it('in the linked presets and their schemas', async () => {
      const sha = commit({
        'presets/strict.yaml': 'schema: tdd\ncontext: Old context\n',
        'presets/light.yaml': PRESET,
        'presets/unlinked.yaml': PRESET,
        'schemas/tdd/schema.yaml': schemaYaml('tdd', ['tests']),
        'schemas/tdd/templates/tests.md': '# Old tests\n',
        'schemas/unused/schema.yaml': schemaYaml('unused', ['tests']),
      });
      link(sha, 'strict', 'light');
      const latest = commit({
        'presets/strict.yaml': 'schema: tdd\ncontext: New context\n',
        'presets/light.yaml': 'schema: new\n',
        'presets/unlinked.yaml': `${PRESET}context: Unlinked\n`,
        'schemas/tdd/templates/tests.md': '# New tests\n',
        'schemas/new/schema.yaml': schemaYaml('new', ['tests']),
        'schemas/new/templates/tests.md': '# Added\n```\ncode\n```\n',
        'schemas/unused/schema.yaml': schemaYaml('unused', ['other']),
      });

      const output = await succeeds();
      expect(output).toMatch(
        new RegExp(
          `^Updated ${repo}\nfrom ${sha}\nto ${latest}\n\nChanges to strict, light:\n\n\`{4}diff\n.*\n\`{4}\n$`,
          's'
        )
      );
      for (const line of [
        '--- old/presets/strict.yaml',
        '+++ new/presets/strict.yaml',
        '-context: Old context',
        '+context: New context',
        '+schema: new',
        '-# Old tests',
        '+# New tests',
        '+# Added',
      ]) {
        expect(output.split('\n').map((text) => text.trimEnd())).toContain(line);
      }
      expect(output.toLowerCase()).not.toContain('unlinked');
      expect(output).not.toContain('unused');
      expect(output).not.toContain(tempDir);
    });

    it('and names only the presets that changed', async () => {
      const sha = commit({
        'presets/strict.yaml': 'schema: tdd\n',
        'presets/light.yaml': PRESET,
        'presets/other.yaml': 'schema: docs\n',
        'schemas/tdd/schema.yaml': schemaYaml('tdd', ['tests']),
        'schemas/tdd/templates/tests.md': '# Old tests\n',
        'schemas/docs/schema.yaml': schemaYaml('docs', ['tests']),
        'schemas/docs/templates/tests.md': '# Docs\n',
      });
      link(sha, 'strict', 'light', 'other');
      // Only the schema that `strict` uses changes.
      commit({ 'schemas/tdd/templates/tests.md': '# New tests\n' });
      const output = await succeeds();
      expect(output).toContain('\n\nChanges to strict:\n\n');
      expect(output).not.toContain('light');
      expect(output).not.toContain('other');
    });

    it('when only presets that are not linked changed', async () => {
      const sha = commit({ 'presets/strict.yaml': PRESET });
      link(sha);
      const latest = commit({ 'presets/other.yaml': PRESET });
      expect(await succeeds()).toBe(
        `Updated ${repo}\nfrom ${sha}\nto ${latest}\n\nNo changes to strict.\n`
      );
    });

    it('without letting a preset hide its changes', async () => {
      link(commit({ 'presets/strict.yaml': PRESET }));
      commit({ 'presets/strict.yaml': `${PRESET}context: |\n  Evil \u202e text\n# \u001b[2K\u001b[1A\n` });
      const output = await succeeds();
      expect(output).toContain('+  Evil ? text');
      expect(output).toContain('+# ?[2K?[1A');
    });

    it("unless it can't, because the pinned commit is gone", async () => {
      link(GONE);
      const latest = commit({ 'presets/strict.yaml': PRESET });
      const output = await succeeds();
      expect(output).toContain("Can't show what changed in strict.");
      expect(output).toContain(GONE);
      expect(links()[0].sha).toBe(latest);
    });
  });

  it('says when a repo is already up to date', async () => {
    link(commit({ 'presets/strict.yaml': PRESET }));
    const before = config();
    expect(await succeeds()).toBe(`${repo} is already up to date.\n`);
    expect(config()).toBe(before);
  });

  it.each([['presets: []\n'], [presetsYaml([{ path: '/gone', use: ['strict'] }])]])(
    'says when there is nothing to update: %s',
    async (text) => {
      configure(text);
      expect(await succeeds()).toContain("There's nothing to update.");
    }
  );

  it('moves a preset that was not valid to a commit where it is', async () => {
    link(commit({ 'presets/strict.yaml': 'rule: oops\n' }));
    expect((await run(['status'])).exitCode).toBe(1);
    const latest = commit({ 'presets/strict.yaml': PRESET });
    const output = await succeeds();
    expect(output).toContain('-rule: oops');
    expect(output).toContain('+schema: spec-driven');
    expect(links()[0].sha).toBe(latest);
    expect((await run(['status'])).exitCode).toBe(0);
  });

  it("updates one repo when another isn't available", async () => {
    const broken = { repo: otherRepo, sha: GONE, use: ['other'] };
    const sha = commit({ 'presets/strict.yaml': PRESET });
    configure(presetsYaml([broken, { repo, sha, use: ['strict'] }]));
    const latest = commit({});
    await succeeds(repo);
    expect(links()).toEqual([broken, { repo, sha: latest, use: ['strict'] }]);
  });

  it('updates a repo when the project also links a folder by a relative path', async () => {
    const from = commit({ 'presets/strict.yaml': PRESET });
    const to = commit({ 'presets/strict.yaml': `${PRESET}context: Hi\n` });
    writePreset(path.join(tempDir, 'local'), 'local', PRESET);
    configure(
      presetsYaml([
        { repo, sha: from, use: ['strict'] },
        { path: '../../local', use: ['local'] },
      ])
    );
    await succeeds();
    expect(links()).toEqual([
      { repo, sha: to, use: ['strict'] },
      { path: '../../local', use: ['local'] },
    ]);
  });

  describe('stops', () => {
    it('when config.yaml changes while it updates', async () => {
      const from = commit({ 'presets/strict.yaml': PRESET });
      const otherSha = commit({ 'presets/other.yaml': PRESET }, 'other/presets');
      commit({ 'presets/strict.yaml': `${PRESET}context: Hi\n` });
      const ours = { repo, sha: from, use: ['strict'] };
      const theirs = { repo: otherRepo, sha: otherSha, use: ['other'] };
      configure(presetsYaml([ours, theirs]));
      const swapped = presetsYaml([theirs, ours]);
      const env = {
        ...host.env,
        XDG_DATA_HOME: path.join(tempDir, 'data'),
        XDG_CONFIG_HOME: path.join(tempDir, 'config'),
      };
      for (const [key, value] of Object.entries(env)) {
        vi.stubEnv(key, value);
      }
      try {
        // Someone reorders the list while the new commit downloads.
        await expect(updatePresets(root, repo, () => configure(swapped))).rejects.toThrow(
          `${configPath()} changed while OpenSpec was updating its presets.`
        );
      } finally {
        vi.unstubAllEnvs();
      }
      expect(config()).toBe(swapped);
    });

    it.each<[string, Record<string, string | null>, string]>([
      ['is gone', { 'presets/strict.yaml': null }, "no preset named 'strict'"],
      ['is not valid', { 'presets/strict.yaml': 'rule: oops\n' }, 'rule'],
      ['has no schema', { 'presets/strict.yaml': 'schema: gone\n' }, "'gone'"],
      [
        'has invalid lifecycle actions',
        { 'presets/strict.yaml': `${PRESET}lifecycle:\n  oops: 1\n` },
        'oops',
      ],
    ])('when a linked preset %s in the latest commit', async (_, files, expected) => {
      const sha = commit({ 'presets/strict.yaml': PRESET, 'README.md': 'Hi\n' });
      link(sha);
      const latest = commit(files);
      const error = await fails();
      expect(error).toContain(`Couldn't update ${repo} from ${sha} to ${latest}: `);
      expect(error).toContain(expected);
    });

    it('when the latest commit has an action with the same name as one of the project\'s', async () => {
      const lifecycle = 'lifecycle:\n  actions:\n    verify-tests:\n      instructions: Go\n';
      const sha = commit({ 'presets/strict.yaml': PRESET });
      configure(presetsYaml([{ repo, sha, use: ['strict'] }]) + lifecycle);
      commit({ 'presets/strict.yaml': PRESET + lifecycle });
      const error = await fails();
      expect(error).toContain("'verify-tests'");
      expect(error).toContain(`presets/strict.yaml in ${repo}`);
      expect(error).toContain(configPath());
      expect(error).not.toContain(path.join(tempDir, 'data'));
    });

    it('when the project does not link the repo', async () => {
      link(commit({ 'presets/strict.yaml': PRESET }));
      expect(await fails(otherRepo)).toContain(`Use one of the repos it links: ${repo}`);
      expect(await fails('https://u:s3cret@example.com/x')).not.toContain('s3cret');
      configure('schema: spec-driven\n');
      expect(await fails(otherRepo)).toContain("It doesn't link any repos.");
    });

    it.each<['offline' | 'denied', string]>([
      ['offline', "can't reach"],
      ['denied', 'Permission denied'],
    ])("when a repo can't be reached (%s)", async (failure, reason) => {
      link(commit({ 'presets/strict.yaml': PRESET }));
      host.fail(failure);
      const error = await fails();
      expect(error).toContain(repo);
      expect(error).toContain(reason);
    });

    it("when only one of several repos can't be updated", async () => {
      configure(
        presetsYaml([
          { repo, sha: commit({ 'presets/strict.yaml': PRESET }), use: ['strict'] },
          { repo: otherRepo, sha: GONE, use: ['other'] },
        ])
      );
      commit({ 'presets/strict.yaml': `${PRESET}context: Hi\n` });
      expect(await fails()).toContain(otherRepo);
    });
  });

  it("isn't done by openspec update", async () => {
    link(commit({ 'presets/strict.yaml': PRESET }));
    commit({ 'presets/strict.yaml': `${PRESET}context: Hi\n` });
    const before = config();
    expect((await run(['update'])).exitCode).toBe(0);
    expect(config()).toBe(before);
  });
});
