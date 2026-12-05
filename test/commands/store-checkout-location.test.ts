import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';

import { getGlobalDataDir, registerStore } from '../../src/core/index.js';
import { writeStoreMetadataState } from '../../src/core/store/index.js';
import { envWithoutGitRepoLocation } from '../../src/core/store/git.js';
import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import { createOpenSpecRoot } from '../helpers/openspec-fixtures.js';

/**
 * A project that declares where its copy of the store lives (#2336): two
 * code worktrees each plan in their own copy, and nothing reaches the
 * registered checkout.
 */
describe('store checkout declared by the project', () => {
  let tempDir: string;
  let env: NodeJS.ProcessEnv;
  let registered: string;

  const gitEnv = {
    ...envWithoutGitRepoLocation(),
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, env: { ...gitEnv, GIT_CONFIG_GLOBAL: path.join(tempDir, 'gitconfig') }, stdio: 'pipe' }).toString();

  const POINTER = 'store:\n  id: team-plans\n  path: .planning\n';

  beforeEach(async () => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-checkout-cli-'))
    );
    fs.writeFileSync(path.join(tempDir, 'gitconfig'), '');
    env = {
      XDG_DATA_HOME: path.join(tempDir, 'data'),
      XDG_CONFIG_HOME: path.join(tempDir, 'config'),
      OPEN_SPEC_INTERACTIVE: '0',
      OPENSPEC_TELEMETRY: '0',
    };

    registered = path.join(tempDir, 'team-plans');
    createOpenSpecRoot(registered);
    await writeStoreMetadataState(registered, { version: 1, id: 'team-plans' });
    git(registered, 'init', '-q', '-b', 'main');
    git(registered, 'add', '-A');
    git(registered, 'commit', '-q', '-m', 'init');
    await registerStore({
      id: 'team-plans',
      localPath: registered,
      globalDataDir: getGlobalDataDir({ env }),
    });
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  function createProject(name: string, branch: string, ignore = true): string {
    const project = path.join(tempDir, name);
    fs.mkdirSync(path.join(project, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(project, 'openspec', 'config.yaml'), POINTER);
    if (ignore) fs.writeFileSync(path.join(project, '.gitignore'), '.planning\n');
    git(project, 'init', '-q', '-b', branch);
    return project;
  }

  function addCopy(project: string, branch: string): string {
    const copy = path.join(project, '.planning');
    git(registered, 'worktree', 'add', '-q', copy, '-b', branch);
    return copy;
  }

  const parseJson = (result: RunCLIResult): any => JSON.parse(result.stdout);

  it('keeps two worktrees planning in their own copies, with the same change name', async () => {
    const code = createProject('code', 'main');
    git(code, 'add', '-A');
    git(code, 'commit', '-q', '-m', 'Declare planning checkout');
    const a = path.join(tempDir, 'code A');
    const b = path.join(tempDir, 'code B');
    git(code, 'worktree', 'add', '-q', a, '-b', 'feat-a');
    git(code, 'worktree', 'add', '-q', b, '-b', 'feat-b');
    const copyA = addCopy(a, 'feat-a');
    const copyB = addCopy(b, 'feat-b');

    for (const [project, copy] of [[a, copyA], [b, copyB]] as const) {
      const created = await runCLI(['new', 'change', 'add-login', '--json'], { cwd: project, env });
      expect(created.exitCode).toBe(0);
      expect(parseJson(created).root).toEqual({
        path: fs.realpathSync.native(copy),
        source: 'declared',
        store_id: 'team-plans',
        store_location: {
          source: 'project',
          defined_in: path.join(project, 'openspec', 'config.yaml'),
        },
      });
      expect(fs.existsSync(path.join(copy, 'openspec', 'changes', 'add-login'))).toBe(true);
    }
    expect(fs.existsSync(path.join(registered, 'openspec', 'changes', 'add-login'))).toBe(false);

    // The flag agents were taught to repeat lands in the same copy.
    const listed = await runCLI(['list', '--json', '--store', 'team-plans'], { cwd: a, env });
    expect(listed.exitCode).toBe(0);
    expect(fs.realpathSync.native(parseJson(listed).root.path)).toBe(fs.realpathSync.native(copyA));

    for (const [project, copy] of [[a, copyA], [b, copyB]] as const) {
      const resumed = await runCLI(['status', '--change', 'add-login', '--json'], { cwd: project, env });
      expect(resumed.exitCode, resumed.stderr).toBe(0);
      expect(fs.realpathSync.native(parseJson(resumed).root.path)).toBe(fs.realpathSync.native(copy));
    }

    const change = path.join('openspec', 'changes', 'add-login');
    fs.writeFileSync(path.join(copyA, change, 'tasks.md'), '- [x] Done\n');
    const deltaDir = path.join(copyA, change, 'specs', 'billing');
    fs.mkdirSync(deltaDir, { recursive: true });
    fs.writeFileSync(path.join(deltaDir, 'spec.md'), [
      '## ADDED Requirements', '', '### Requirement: Billing', 'The system SHALL bill.',
      '', '#### Scenario: Charges due', '- **WHEN** due', '- **THEN** billed', '',
    ].join('\n'));
    const archived = await runCLI(['archive', 'add-login', '--yes', '--json'], { cwd: a, env });
    expect(archived.exitCode, archived.stderr).toBe(0);
    const spec = path.join('openspec', 'specs', 'billing', 'spec.md');
    expect(fs.existsSync(path.join(copyA, spec))).toBe(true);
    expect(fs.existsSync(path.join(copyB, spec))).toBe(false);
    expect(fs.existsSync(path.join(registered, spec))).toBe(false);
    expect(fs.existsSync(path.join(copyB, change))).toBe(true);
    expect(fs.existsSync(path.join(registered, change))).toBe(false);
  });

  it('reports the missing path and stops before writing, even with a store flag', async () => {
    const project = createProject('code worktree', 'feat-a');
    for (const args of [[], ['--store', 'team-plans']]) {
      const result = await runCLI(['new', 'change', 'add-login', '--json', ...args], { cwd: project, env });
      expect(result.exitCode).not.toBe(0);
      const [diagnostic] = parseJson(result).status;
      expect(diagnostic.code).toBe('store_checkout_missing');
      expect(diagnostic.fix).toContain(path.join(project, '.planning'));
      expect(diagnostic.fix).not.toMatch(/git (clone|worktree|-C)/);
    }
    expect(fs.existsSync(path.join(registered, 'openspec', 'changes', 'add-login'))).toBe(false);
    expect(fs.existsSync(path.join(project, '.planning'))).toBe(false);
  });

  it('shows in doctor how the store was found, and warns when the copy is not ignored', async () => {
    const ignored = createProject('wt-a', 'feat-a');
    addCopy(ignored, 'feat-a');
    const clean = await runCLI(['doctor'], { cwd: ignored, env });
    expect(clean.exitCode).toBe(0);
    expect(clean.stdout).toContain(
      `Found by: path declared in ${path.join(ignored, 'openspec', 'config.yaml')}`
    );
    expect(clean.stdout).not.toContain('does not ignore it');

    const exposed = createProject('wt-b', 'feat-b', false);
    addCopy(exposed, 'feat-b');
    const warned = await runCLI(['doctor', '--json'], { cwd: exposed, env });
    const codes = JSON.stringify(parseJson(warned));
    expect(codes).toContain('store_checkout_not_ignored');
    expect(codes).toContain(`Add .planning to ${path.join(exposed, '.gitignore')}.`.replace(/\\/g, '\\\\'));
  });

  it('lists the copy this project uses, and the registered checkout elsewhere', async () => {
    const project = createProject('wt-a', 'feat-a');
    const copy = addCopy(project, 'feat-a');

    const inside = parseJson(await runCLI(['store', 'list', '--json'], { cwd: project, env }));
    expect(inside.stores).toEqual([
      expect.objectContaining({
        id: 'team-plans',
        root: copy,
        defined_in: path.join(project, 'openspec', 'config.yaml'),
        registered_root: registered,
      }),
    ]);

    const outside = parseJson(await runCLI(['store', 'list', '--json'], { cwd: tempDir, env }));
    expect(outside.stores).toEqual([expect.objectContaining({ id: 'team-plans', root: registered })]);
    expect(outside.stores[0].defined_in).toBeUndefined();
  });
});
