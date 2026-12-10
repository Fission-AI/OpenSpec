import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { FakeGitHost } from '../helpers/fake-git-host.js';
import { createOpenSpecRoot } from '../helpers/openspec-fixtures.js';
import { presetsYaml, schemaYaml } from '../helpers/presets.js';
import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import { cleanupTempPath } from '../helpers/temp-cleanup.js';

describe('presets linked from a git repo', { timeout: 30_000 }, () => {
  let tempDir: string;
  let root: string;
  let host: FakeGitHost;
  let repo: string;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-preset-downloads-'))
    );
    root = path.join(tempDir, 'app');
    createOpenSpecRoot(root);
    host = new FakeGitHost(path.join(tempDir, 'host'));
    repo = host.url('acme/presets');
  });

  afterEach(() => cleanupTempPath(tempDir));

  const run = (args: string[], cwd = root): Promise<RunCLIResult> =>
    runCLI(args, {
      cwd,
      env: {
        ...host.env,
        XDG_DATA_HOME: path.join(tempDir, 'data'),
        XDG_CONFIG_HOME: path.join(tempDir, 'config'),
      },
    });
  const json = async (args: string[]): Promise<any> =>
    JSON.parse((await run([...args, '--json'])).stdout);

  const commit = (files: Record<string, string>) => host.commit('acme/presets', files);
  const link = (sha: string) =>
    fs.writeFileSync(
      path.join(root, 'openspec', 'config.yaml'),
      presetsYaml([{ repo, sha, use: ['strict'] }])
    );
  const addChange = (name: string) => {
    const dir = path.join(root, 'openspec', 'changes', name);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, '.openspec.yaml'), 'preset: strict\n');
    return dir;
  };
  /** The content of every file in a folder. */
  const snapshot = (dir: string): Record<string, string> =>
    Object.fromEntries(
      fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        .map((file) => [file, fs.readFileSync(file, 'utf-8')])
    );

  it('are downloaded by the next command, once', async () => {
    link(commit({ 'presets/strict.yaml': 'schema: spec-driven\n' }));
    addChange('add-login');
    const before = snapshot(root);

    const first = await run(['status', '--change', 'add-login']);
    expect(first.exitCode, first.stderr).toBe(0);
    expect(first.stdout).toContain('Preset: strict');
    expect(first.stderr).toContain(`Downloading the preset collection ${repo}...`);
    expect(snapshot(root)).toEqual(before);

    const { connections } = host;
    expect(connections).toBeGreaterThan(0);
    host.fail('offline');
    const second = await run(['status', '--change', 'add-login']);
    expect(second.exitCode).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    expect(host.connections).toBe(connections);
  });

  it('keep standard output to JSON with --json', async () => {
    link(commit({ 'presets/strict.yaml': 'schema: spec-driven\n' }));
    addChange('add-login');
    const result = await run(['status', '--change', 'add-login', '--json']);
    expect(host.connections).toBeGreaterThan(0);
    expect(JSON.parse(result.stdout).preset).toBe('strict');
  });

  it.each<[string[]]>([
    [['init', '--tools', 'none']],
    [['update']],
    [['doctor']],
    [['--version']],
    [['--help']],
    [['__complete', 'changes']],
    [['__complete', 'schemas']],
  ])('are not downloaded by openspec %j', async (args) => {
    link(commit({ 'presets/strict.yaml': 'schema: spec-driven\n' }));
    addChange('add-login');
    const result = await run(args);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(host.connections).toBe(0);
  });

  it.each<['offline' | 'denied', string]>([
    ['offline', 'replace repo and sha with path'],
    ['denied', 'Permission denied'],
  ])('stop commands when they can\'t be downloaded (%s)', async (failure, expected) => {
    const sha = commit({ 'presets/strict.yaml': 'schema: spec-driven\n' });
    link(sha);
    const change = addChange('add-login');
    fs.writeFileSync(path.join(change, 'proposal.md'), '# Login\n');
    const before = snapshot(root);
    host.fail(failure);

    for (const args of [
      ['list'],
      ['status', '--change', 'add-login'],
      ['new', 'change', 'other'],
      ['instructions', 'archive', '--change', 'add-login'],
      ['archive', 'add-login', '--yes'],
    ]) {
      const text = await run(args);
      expect(text.exitCode, args.join(' ')).toBe(1);
      expect(text.stderr).toContain(repo);
      expect(text.stderr).toContain(expected);

      const result = await run([...args, '--json']);
      expect(result.exitCode, args.join(' ')).toBe(1);
      expect(JSON.parse(result.stdout).status[0].code).toBe('preset_download_failed');
    }
    expect(snapshot(root)).toEqual(before);
  });

  it('stop commands when the commit does not exist', async () => {
    commit({ 'presets/strict.yaml': 'schema: spec-driven\n' });
    const sha = '3f9c2e1a7b5d4c0e9f8a1b2c3d4e5f6a7b8c9d0e';
    link(sha);
    const result = await run(['list']);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(sha);
    expect(result.stderr).toContain('openspec preset update');
  });

  it('stop commands when the URL contains a password', async () => {
    fs.writeFileSync(
      path.join(root, 'openspec', 'config.yaml'),
      presetsYaml([
        { repo: 'https://s3cret@github.com/acme/presets', sha: 'f'.repeat(40), use: ['strict'] },
      ])
    );
    for (const args of [['list'], ['list', '--json']]) {
      const result = await run(args);
      expect(result.exitCode).toBe(1);
      expect(result.stdout + result.stderr).toContain(
        'Remove the @ and everything between it and https://.'
      );
      expect(result.stdout + result.stderr).not.toContain('s3cret');
    }
  });

  it('move changes in progress when sha changes', async () => {
    const schema = (artifacts: string[]) => ({
      'schemas/tdd/schema.yaml': schemaYaml('tdd', artifacts),
      ...Object.fromEntries(artifacts.map((id) => [`schemas/tdd/templates/${id}.md`, `# ${id}\n`])),
    });
    const first = commit({
      ...schema(['tests']),
      'presets/strict.yaml': 'schema: tdd\nrules: {tests: [first]}\n',
    });
    const second = commit({
      ...schema(['tests', 'review']),
      'presets/strict.yaml': 'schema: tdd\nrules: {tests: [first, second]}\n',
    });
    link(first);
    const change = addChange('add-login');
    fs.writeFileSync(path.join(change, 'tests.md'), '# Tests\n');
    const rules = async () =>
      (await json(['instructions', 'tests', '--change', 'add-login'])).rules;
    const artifacts = async () =>
      (await json(['status', '--change', 'add-login'])).artifacts.map((artifact: any) => [
        artifact.id,
        artifact.status,
      ]);

    expect(await rules()).toEqual(['first']);
    expect(await artifacts()).toEqual([['tests', 'done']]);

    link(second);
    expect(await rules()).toEqual(['first', 'second']);
    expect(await artifacts()).toEqual([['tests', 'done'], ['review', 'ready']]);

    link(first);
    expect(await rules()).toEqual(['first']);
  });

  it('can be at different commits in different projects', async () => {
    const first = commit({ 'presets/strict.yaml': 'schema: spec-driven\ncontext: first\n' });
    const second = commit({ 'presets/strict.yaml': 'schema: spec-driven\ncontext: second\n' });
    link(first);
    const other = path.join(tempDir, 'other');
    fs.cpSync(root, other, { recursive: true });
    link(second);
    const context = async (cwd: string) =>
      JSON.parse((await run(['instructions', 'create', '--json'], cwd)).stdout).context;
    expect(await context(root)).toBe('second');
    expect(await context(other)).toBe('first');
  });
});
