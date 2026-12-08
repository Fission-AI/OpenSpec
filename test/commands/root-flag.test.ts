import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { runCLI } from '../helpers/run-cli.js';
import { createOpenSpecRoot } from '../helpers/openspec-fixtures.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf-8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
}

describe('universal --root <path> addressing and boundaries (#2357)', () => {
  let tempDir: string;
  let env: NodeJS.ProcessEnv;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-root-flag-'))
    );
    env = {
      XDG_DATA_HOME: path.join(tempDir, 'data'),
      XDG_CONFIG_HOME: path.join(tempDir, 'config'),
      OPEN_SPEC_INTERACTIVE: '0',
      OPENSPEC_TELEMETRY: '0',
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    };
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('targets any plain unregistered non-Git OpenSpec directory across all root-aware commands', async () => {
    const plainRoot = path.join(tempDir, 'shared-folder');
    createOpenSpecRoot(plainRoot);
    fs.mkdirSync(path.join(plainRoot, 'openspec', 'specs', 'payments'), { recursive: true });
    fs.writeFileSync(
      path.join(plainRoot, 'openspec', 'specs', 'payments', 'spec.md'),
      '# Payments\n\n## Purpose\nHandle charges.\n\n## Requirements\n\n### Requirement: Charge cards\nThe system SHALL charge cards.\n\n#### Scenario: Valid card\n- **WHEN** a valid card is submitted\n- **THEN** the charge succeeds\n'
    );

    const callerDir = path.join(tempDir, 'unrelated-caller');
    fs.mkdirSync(callerDir, { recursive: true });

    const created = await runCLI(['new', 'change', 'add-receipts', '--root', plainRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(created.exitCode, created.stderr).toBe(0);
    const createdJson = JSON.parse(created.stdout);
    expect(createdJson.root).toMatchObject({ source: 'root', path: plainRoot });
    expect(createdJson.root.store_id).toBeUndefined();
    expect(fs.existsSync(path.join(callerDir, 'openspec'))).toBe(false);

    const listed = await runCLI(['list', '--root', plainRoot, '--json'], { cwd: callerDir, env });
    expect(listed.exitCode, listed.stderr).toBe(0);
    expect(JSON.parse(listed.stdout).changes.map((c: any) => c.name)).toEqual(['add-receipts']);

    const statusRes = await runCLI(
      ['status', '--change', 'add-receipts', '--root', plainRoot, '--json'],
      { cwd: callerDir, env }
    );
    expect(statusRes.exitCode, statusRes.stderr).toBe(0);
    const statusJson = JSON.parse(statusRes.stdout);
    expect(statusJson.nextSteps[0]).toContain(`--root ${plainRoot}`);
    expect(statusJson.actionContext.allowedEditRoots).toEqual([plainRoot]);
    expect(statusJson.actionContext.constraints[0]).toContain('external OpenSpec root');
    expect(statusJson.actionContext.constraints[0]).not.toContain('Repo-local change artifacts');

    const statusAll = await runCLI(['status', '--all', '--root', plainRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(statusAll.exitCode, statusAll.stderr).toBe(0);
    expect(JSON.parse(statusAll.stdout).changes).toHaveLength(1);

    const instrRes = await runCLI(
      ['instructions', 'proposal', '--change', 'add-receipts', '--root', plainRoot, '--json'],
      { cwd: callerDir, env }
    );
    expect(instrRes.exitCode, instrRes.stderr).toBe(0);
    expect(JSON.parse(instrRes.stdout).changeDir).toBe(
      path.join(plainRoot, 'openspec', 'changes', 'add-receipts')
    );

    const showRes = await runCLI(
      ['show', 'payments', '--type', 'spec', '--root', plainRoot, '--json'],
      { cwd: callerDir, env }
    );
    expect(showRes.exitCode, showRes.stderr).toBe(0);
    expect(JSON.parse(showRes.stdout).id).toBe('payments');

    const valRes = await runCLI(
      ['validate', 'payments', '--type', 'spec', '--root', plainRoot, '--json'],
      { cwd: callerDir, env }
    );
    expect(valRes.exitCode, valRes.stderr).toBe(0);

    const schemasRes = await runCLI(['schemas', '--root', plainRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(schemasRes.exitCode, schemasRes.stderr).toBe(0);

    const ctxRes = await runCLI(['context', '--root', plainRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(ctxRes.exitCode, ctxRes.stderr).toBe(0);
    expect(JSON.parse(ctxRes.stdout).root).toMatchObject({ source: 'root', path: plainRoot });

    const doctorRes = await runCLI(['doctor', '--root', plainRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(doctorRes.exitCode, doctorRes.stderr).toBe(0);

    const lifecycleRes = await runCLI(['lifecycle', 'actions', '--root', plainRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(lifecycleRes.exitCode, lifecycleRes.stderr).toBe(0);

    const viewRes = await runCLI(['view', '--root', plainRoot], { cwd: callerDir, env });
    expect(viewRes.exitCode, viewRes.stderr).toBe(0);
    expect(viewRes.stdout).toContain('add-receipts');

    const archiveRes = await runCLI(
      ['archive', 'add-receipts', '--root', plainRoot, '--skip-specs', '--no-validate', '--yes', '--json'],
      { cwd: callerDir, env }
    );
    expect(archiveRes.exitCode, archiveRes.stderr).toBe(0);
    expect(fs.existsSync(path.join(plainRoot, 'openspec', 'changes', 'add-receipts'))).toBe(false);
  }, 30_000);

  it('infers store provenance on a Git worktree of a registered store (actionContext, hints, references self-dedup)', async () => {
    const teamStore = path.join(tempDir, 'team-plans');
    const platformStore = path.join(tempDir, 'platform-specs');

    expect(
      (await runCLI(['store', 'setup', 'team-plans', '--path', teamStore, '--json'], { cwd: tempDir, env })).exitCode
    ).toBe(0);
    expect(
      (await runCLI(['store', 'setup', 'platform-specs', '--path', platformStore, '--json'], { cwd: tempDir, env })).exitCode
    ).toBe(0);

    // Reference both team-plans (self) and platform-specs inside team-plans config
    fs.writeFileSync(
      path.join(teamStore, 'openspec', 'config.yaml'),
      'schema: spec-driven\nreferences:\n  - team-plans\n  - platform-specs\n'
    );
    fs.mkdirSync(path.join(platformStore, 'openspec', 'specs', 'identity'), { recursive: true });
    fs.writeFileSync(
      path.join(platformStore, 'openspec', 'specs', 'identity', 'spec.md'),
      '# Identity\n\n## Purpose\nSSO.\n\n## Requirements\n'
    );
    git(teamStore, ['add', '-A']);
    git(teamStore, ['commit', '-m', 'Add references']);
    git(platformStore, ['add', '-A']);
    git(platformStore, ['commit', '-m', 'Add identity spec']);

    // Create declaring app repo
    const webApp = path.join(tempDir, 'web-app');
    fs.mkdirSync(path.join(webApp, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(webApp, 'openspec', 'config.yaml'), 'store: team-plans\n');

    // Agent creates its own standard Git worktree for an isolated planning branch
    const storeWt = path.join(tempDir, 'team-plans-wt-sso');
    git(teamStore, ['worktree', 'add', '-b', 'plan/add-sso', storeWt, 'HEAD']);

    const created = await runCLI(['new', 'change', 'add-sso', '--root', storeWt, '--json'], {
      cwd: webApp,
      env,
    });
    expect(created.exitCode, created.stderr).toBe(0);
    const createdJson = JSON.parse(created.stdout);
    expect(createdJson.root).toMatchObject({
      source: 'root',
      path: storeWt,
      store_id: 'team-plans',
    });

    // Primary store checkout stays completely untouched
    expect(git(teamStore, ['status', '--porcelain'])).toBe('');
    expect(fs.existsSync(path.join(teamStore, 'openspec', 'changes', 'add-sso'))).toBe(false);

    // Status preserves --root <storeWt> in nextSteps AND knows webApp is the declaring implementation root
    const statusRes = await runCLI(
      ['status', '--change', 'add-sso', '--root', storeWt, '--json'],
      { cwd: webApp, env }
    );
    expect(statusRes.exitCode, statusRes.stderr).toBe(0);
    const statusJson = JSON.parse(statusRes.stdout);
    expect(statusJson.nextSteps[0]).toContain(`--root ${storeWt}`);
    expect(statusJson.nextSteps[0]).not.toContain('--store team-plans');
    expect(statusJson.actionContext.allowedEditRoots).toEqual([webApp, storeWt]);
    expect(statusJson.actionContext.constraints[0]).toContain(`store 'team-plans' (${storeWt})`);
    expect(statusJson.actionContext.constraints[0]).toContain(webApp);

    // Instructions omits self-reference (`team-plans`) via gitCommonDir while keeping `platform-specs`
    const instrRes = await runCLI(
      ['instructions', 'proposal', '--change', 'add-sso', '--root', storeWt, '--json'],
      { cwd: webApp, env }
    );
    expect(instrRes.exitCode, instrRes.stderr).toBe(0);
    const instrJson = JSON.parse(instrRes.stdout);
    const refStores = (instrJson.references ?? []).map((r: any) => r.store_id);
    expect(refStores).toEqual(['platform-specs']);
  }, 30_000);

  it('behaves deterministically on --store regardless of dirty state or linked code worktrees', async () => {
    const teamStore = path.join(tempDir, 'team-plans');
    expect(
      (await runCLI(['store', 'setup', 'team-plans', '--path', teamStore, '--json'], { cwd: tempDir, env })).exitCode
    ).toBe(0);

    // Make teamStore dirty and invoke from a linked worktree of another repo
    fs.writeFileSync(path.join(teamStore, 'dirty.txt'), 'uncommitted\n');
    const codeRepo = path.join(tempDir, 'app');
    fs.mkdirSync(codeRepo, { recursive: true });
    git(codeRepo, ['init', '-b', 'main']);
    fs.writeFileSync(path.join(codeRepo, 'index.ts'), 'export {};\n');
    git(codeRepo, ['add', '-A']);
    git(codeRepo, ['commit', '-m', 'Init']);
    const codeWt = path.join(tempDir, 'app-wt');
    git(codeRepo, ['worktree', 'add', '-b', 'feat/x', codeWt, 'main']);

    const created = await runCLI(['new', 'change', 'add-search', '--store', 'team-plans', '--json'], {
      cwd: codeWt,
      env,
    });
    expect(created.exitCode, created.stderr).toBe(0);
    const json = JSON.parse(created.stdout);

    // Always writes to the addressed store path; OpenSpec creates NO hidden worktrees or branches
    expect(json.change.path).toBe(path.join(teamStore, 'openspec', 'changes', 'add-search'));
    expect(git(teamStore, ['worktree', 'list', '--porcelain']).split('\n').filter((l) => l.startsWith('worktree '))).toHaveLength(1);
    expect(git(teamStore, ['branch', '--list', 'openspec/*'])).toBe('');
  }, 20_000);

  it('fails closed on conflicting selectors, missing roots, file paths, and directories without openspec/', async () => {
    const validRoot = path.join(tempDir, 'valid-root');
    createOpenSpecRoot(validRoot);
    const missingRoot = path.join(tempDir, 'does-not-exist');
    const plainDir = path.join(tempDir, 'no-openspec');
    fs.mkdirSync(plainDir, { recursive: true });
    const filePath = path.join(tempDir, 'some-file.txt');
    fs.writeFileSync(filePath, 'hello\n');

    const conflict = await runCLI(
      ['list', '--root', validRoot, '--store', 'team-plans', '--json'],
      { cwd: tempDir, env }
    );
    expect(conflict.exitCode).toBe(1);
    expect(JSON.parse(conflict.stdout).status[0].code).toBe('conflicting_root_selectors');

    const missing = await runCLI(['list', '--root', missingRoot, '--json'], { cwd: tempDir, env });
    expect(missing.exitCode).toBe(1);
    expect(JSON.parse(missing.stdout).status[0].code).toBe('root_not_found');

    const notDir = await runCLI(['list', '--root', filePath, '--json'], { cwd: tempDir, env });
    expect(notDir.exitCode).toBe(1);
    expect(JSON.parse(notDir.stdout).status[0].code).toBe('invalid_root_path');

    const unhealthy = await runCLI(['new', 'change', 'foo', '--root', plainDir, '--json'], {
      cwd: tempDir,
      env,
    });
    expect(unhealthy.exitCode).toBe(1);
    expect(JSON.parse(unhealthy.stdout).status[0].code).toBe('unhealthy_openspec_root');
    // Never fabricates an implicit openspec/ directory inside --root
    expect(fs.existsSync(path.join(plainDir, 'openspec'))).toBe(false);
  });

  it('stops walking up at a nested coding-tool Git worktree boundary (.claude/worktrees/)', async () => {
    const mainRepo = path.join(tempDir, 'main-repo');
    fs.mkdirSync(mainRepo, { recursive: true });
    git(mainRepo, ['init', '-b', 'main']);
    fs.writeFileSync(path.join(mainRepo, 'README.md'), '# App\n');
    git(mainRepo, ['add', '-A']);
    git(mainRepo, ['commit', '-m', 'Init without openspec']);

    // Add openspec/ ONLY in the main checkout (uncommitted or on another branch)
    createOpenSpecRoot(mainRepo);

    // Create a nested worktree inside .claude/worktrees/session-1 (does NOT have openspec/)
    const nestedWt = path.join(mainRepo, '.claude', 'worktrees', 'session-1');
    fs.mkdirSync(path.dirname(nestedWt), { recursive: true });
    git(mainRepo, ['worktree', 'add', '-b', 'session-1', nestedWt, 'main']);

    // Must NOT silently escape the worktree's .git boundary and adopt mainRepo's openspec/
    const res = await runCLI(['list', '--json'], { cwd: nestedWt, env });
    expect(res.exitCode).toBe(1);
    const data = JSON.parse(res.stdout);
    expect(data.root).toBeNull();
  });

  it('preserves source=root on minimal config-only --root directories and isolates non-Git roots inside an enclosing Git repo', async () => {
    const monorepo = path.join(tempDir, 'monorepo');
    fs.mkdirSync(monorepo, { recursive: true });
    git(monorepo, ['init', '-b', 'main']);

    // Minimal config-only root (no specs/ or changes/ yet, no store: pointer)
    const minimalRoot = path.join(monorepo, 'pkg-minimal');
    fs.mkdirSync(path.join(minimalRoot, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(minimalRoot, 'openspec', 'config.yaml'), 'schema: spec-driven\n');

    // A non-Git registered store inside the same enclosing Git repo
    const noGitStore = path.join(monorepo, 'nested-store');
    createOpenSpecRoot(noGitStore);
    expect(
      (
        await runCLI(
          ['store', 'register', noGitStore, '--id', 'nested-store', '--yes', '--json'],
          { cwd: tempDir, env }
        )
      ).exitCode
    ).toBe(0);

    // Targeting minimalRoot via --root must keep source='root', preserve --root in hints,
    // and NOT falsely inherit nested-store's store_id via the enclosing monorepo .git!
    const created = await runCLI(['new', 'change', 'add-foo', '--root', minimalRoot, '--json'], {
      cwd: tempDir,
      env,
    });
    expect(created.exitCode, created.stderr).toBe(0);
    const createdJson = JSON.parse(created.stdout);
    expect(createdJson.root).toEqual({ source: 'root', path: minimalRoot });

    const statusRes = await runCLI(['status', '--change', 'add-foo', '--root', minimalRoot, '--json'], {
      cwd: tempDir,
      env,
    });
    expect(statusRes.exitCode, statusRes.stderr).toBe(0);
    const statusJson = JSON.parse(statusRes.stdout);
    expect(statusJson.nextSteps[0]).toContain(`--root ${minimalRoot}`);
  }, 20_000);
});
