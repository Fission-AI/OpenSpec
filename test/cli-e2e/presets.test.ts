import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { FakeGitHost } from '../helpers/fake-git-host.js';
import { runCLI } from '../helpers/run-cli.js';
import { cleanupTempPath } from '../helpers/temp-cleanup.js';

const preset = (rule: string) => `schema: spec-driven
context: We test first.
rules:
  tasks:
    - ${rule}
operations:
  archive:
    guidance:
      - Summarize the change
`;

/** A team shares a preset through a git repo, uses it for a change, and then updates it. */
describe('presets from start to finish', { timeout: 60_000 }, () => {
  let tempDir: string;
  let root: string;
  let host: FakeGitHost;

  beforeAll(() => {
    tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-presets-e2e-')));
    root = path.join(tempDir, 'app');
    fs.mkdirSync(root);
    host = new FakeGitHost(path.join(tempDir, 'host'));
  });

  afterAll(() => cleanupTempPath(tempDir));

  const run = async (...args: string[]): Promise<string> => {
    const result = await runCLI(args, {
      cwd: root,
      env: {
        ...host.env,
        XDG_DATA_HOME: path.join(tempDir, 'data'),
        XDG_CONFIG_HOME: path.join(tempDir, 'config'),
      },
    });
    expect(result.exitCode, `${args.join(' ')}\n${result.stderr}`).toBe(0);
    return result.stdout;
  };
  const json = async (...args: string[]) => JSON.parse(await run(...args, '--json'));

  it('links a preset, uses it for a change, updates it, and archives the change', async () => {
    const repo = host.url('acme/presets');
    const commit = (rule: string) =>
      host.commit('acme/presets', { 'presets/strict-tdd.yaml': preset(rule) });

    await run('init', '--tools', 'none');
    const first = commit('Write a test');
    await run('preset', 'add', 'strict-tdd', repo);

    expect((await json('new', 'change', 'add-login')).change.preset).toBe('strict-tdd');
    const changeDir = path.join(root, 'openspec', 'changes', 'add-login');
    expect(fs.readFileSync(path.join(changeDir, '.openspec.yaml'), 'utf-8')).toMatch(
      /^preset: strict-tdd$/m
    );

    const before = await json('instructions', 'tasks', '--change', 'add-login');
    expect(before).toMatchObject({
      preset: 'strict-tdd',
      context: 'We test first.',
      rules: ['Write a test'],
    });

    const second = commit('Write a failing test');
    const update = await run('preset', 'update');
    expect(update).toContain(`from ${first}\nto ${second}`);
    expect(update).toContain('-    - Write a test\n+    - Write a failing test\n');
    const after = await json('instructions', 'tasks', '--change', 'add-login');
    expect(after.rules).toEqual(['Write a failing test']);

    // From here on, everything works offline.
    host.fail('offline');
    const { connections } = host;
    const files = {
      'proposal.md':
        '## Why\n\nPeople need to sign in to the app before they can use it, so they need a login page.\n\n## What Changes\n\n- Add a login page\n',
      'design.md': '## Context\n\nNone.\n',
      'tasks.md': '## 1. Login\n\n- [x] 1.1 Add the page\n',
      'specs/login/spec.md':
        '## ADDED Requirements\n\n### Requirement: Log in\n\nThe app SHALL let people log in.\n\n#### Scenario: Right password\n\n- **WHEN** someone enters the right password\n- **THEN** they are logged in\n',
    };
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(changeDir, ...name.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
    await run('validate', 'add-login', '--strict');
    expect(await json('instructions', 'archive', '--change', 'add-login')).toMatchObject({
      preset: 'strict-tdd',
      operationGuidance: ['Summarize the change'],
    });
    await run('archive', 'add-login', '--yes');

    expect(fs.existsSync(changeDir)).toBe(false);
    const archive = path.join(root, 'openspec', 'changes', 'archive');
    const archived = fs.readdirSync(archive).find((name) => name.endsWith('-add-login'))!;
    expect(fs.readFileSync(path.join(archive, archived, '.openspec.yaml'), 'utf-8')).toMatch(
      /^preset: strict-tdd$/m
    );
    expect(
      fs.readFileSync(path.join(root, 'openspec', 'specs', 'login', 'spec.md'), 'utf-8')
    ).toContain('### Requirement: Log in');
    expect(host.connections).toBe(connections);
  });
});
