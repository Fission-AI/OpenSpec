import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import {
  writeStoreMetadataState,
  writeStoreRegistryState,
} from '../../src/core/store/foundation.js';
import { envWithoutGitRepoLocation } from '../../src/core/store/git.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    env: {
      ...envWithoutGitRepoLocation(),
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
    encoding: 'utf-8',
  }).trim();
}

function parseJson(result: RunCLIResult): any {
  expect(result.stdout.trim(), `expected JSON stdout (stderr: ${result.stderr})`).not.toBe('');
  return JSON.parse(result.stdout);
}

function createOpenSpecRoot(rootDir: string, configYaml = 'schema: spec-driven\n'): void {
  fs.mkdirSync(path.join(rootDir, 'openspec', 'specs', 'auth'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'openspec', 'changes', 'archive'), { recursive: true });
  fs.writeFileSync(path.join(rootDir, 'openspec', 'config.yaml'), configYaml);
  fs.writeFileSync(
    path.join(rootDir, 'openspec', 'specs', 'auth', 'spec.md'),
    '# Auth Specification\n\n## Purpose\nHandles user authentication.\n\n## Requirements\n\n### Requirement: Login\nThe system SHALL authenticate users.\n\n#### Scenario: Valid login\n- **WHEN** credentials are valid\n- **THEN** access is granted\n'
  );
}

describe('--root flag, .git boundary guard, and #2364 resolution state', () => {
  let tempDir: string;
  let dataDir: string;
  let configDir: string;
  let env: Record<string, string | undefined>;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-root-flag-'))
    );
    dataDir = path.join(tempDir, 'xdg-data');
    configDir = path.join(tempDir, 'xdg-config');
    env = {
      XDG_DATA_HOME: dataDir,
      XDG_CONFIG_HOME: configDir,
      OPENSPEC_TELEMETRY: '0',
    };
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('targets an unregistered non-Git OpenSpec root across core commands including templates', async () => {
    const externalRoot = path.join(tempDir, 'external-plans');
    const callerDir = path.join(tempDir, 'caller');
    fs.mkdirSync(callerDir, { recursive: true });
    createOpenSpecRoot(externalRoot);

    const created = await runCLI(['new', 'change', 'add-sso', '--root', externalRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(created.exitCode).toBe(0);
    const createdJson = parseJson(created);
    expect(createdJson.root).toEqual({ path: externalRoot, source: 'root' });
    expect(fs.existsSync(path.join(externalRoot, 'openspec', 'changes', 'add-sso', '.openspec.yaml'))).toBe(true);
    expect(fs.existsSync(path.join(callerDir, 'openspec'))).toBe(false);

    const status = await runCLI(['status', '--change', 'add-sso', '--root', externalRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(status.exitCode).toBe(0);
    const statusJson = parseJson(status);
    expect(statusJson.root).toEqual({ path: externalRoot, source: 'root' });
    expect(statusJson.nextSteps[0]).toContain(`--root ${externalRoot}`);
    expect(statusJson.actionContext.allowedEditRoots).toEqual([externalRoot]);
    expect(statusJson.actionContext.constraints[0]).toContain('external OpenSpec root');

    const listed = await runCLI(['list', '--root', externalRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(listed.exitCode).toBe(0);
    expect(parseJson(listed).changes.map((c: any) => c.name)).toEqual(['add-sso']);

    const specs = await runCLI(['show', 'auth', '--type', 'spec', '--root', externalRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(specs.exitCode).toBe(0);
    expect(parseJson(specs).id).toBe('auth');

    const templates = await runCLI(['templates', '--root', externalRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(templates.exitCode).toBe(0);
    expect(parseJson(templates).proposal.path).toContain('proposal.md');

    const schemas = await runCLI(['schemas', '--root', externalRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(schemas.exitCode).toBe(0);
    expect(parseJson(schemas).some((s: any) => s.name === 'spec-driven')).toBe(true);
  });

  it('infers store provenance, omits self-references, and preserves sticky --root on linked Git worktrees', async () => {
    const storeRoot = path.join(tempDir, 'team-plans');
    fs.mkdirSync(storeRoot, { recursive: true });
    git(storeRoot, ['init', '-b', 'main']);
    createOpenSpecRoot(
      storeRoot,
      'schema: spec-driven\nreferences:\n  - team-plans\n'
    );
    await writeStoreMetadataState(storeRoot, { version: 1, id: 'team-plans' });
    git(storeRoot, ['add', '.']);
    git(storeRoot, ['commit', '-m', 'init store']);

    await writeStoreRegistryState(
      {
        version: 1,
        stores: {
          'team-plans': { backend: { type: 'git', local_path: storeRoot } },
        },
      },
      { globalDataDir: path.join(dataDir, 'openspec') }
    );

    const worktreeRoot = path.join(tempDir, 'team-plans-wt');
    git(storeRoot, ['worktree', 'add', worktreeRoot, '-b', 'feat/worktree-change']);

    const appRepo = path.join(tempDir, 'web-app');
    fs.mkdirSync(path.join(appRepo, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(appRepo, 'openspec', 'config.yaml'), 'store: team-plans\n');

    const created = await runCLI(['new', 'change', 'wt-change', '--root', worktreeRoot, '--json'], {
      cwd: appRepo,
      env,
    });
    expect(created.exitCode).toBe(0);
    const createdJson = parseJson(created);
    expect(createdJson.root).toEqual({
      path: worktreeRoot,
      source: 'root',
      store_id: 'team-plans',
    });
    expect(fs.existsSync(path.join(storeRoot, 'openspec', 'changes', 'wt-change'))).toBe(false);
    expect(fs.existsSync(path.join(worktreeRoot, 'openspec', 'changes', 'wt-change'))).toBe(true);

    const status = await runCLI(['status', '--change', 'wt-change', '--root', worktreeRoot, '--json'], {
      cwd: appRepo,
      env,
    });
    expect(status.exitCode).toBe(0);
    const statusJson = parseJson(status);
    expect(statusJson.nextSteps[0]).toContain(`--root ${worktreeRoot}`);
    expect(statusJson.actionContext.allowedEditRoots).toEqual([appRepo, worktreeRoot]);

    const instructions = await runCLI(
      ['instructions', 'proposal', '--change', 'wt-change', '--root', worktreeRoot, '--json'],
      { cwd: appRepo, env }
    );
    expect(instructions.exitCode).toBe(0);
    // Self-reference to team-plans is omitted even from a linked worktree.
    expect(parseJson(instructions).references).toBeUndefined();
  });

  it('refuses --root on a config-only pointer repo rather than silently redirecting', async () => {
    const storeRoot = path.join(tempDir, 'team-plans');
    createOpenSpecRoot(storeRoot);
    await writeStoreMetadataState(storeRoot, { version: 1, id: 'team-plans' });
    await writeStoreRegistryState(
      {
        version: 1,
        stores: {
          'team-plans': { backend: { type: 'git', local_path: storeRoot } },
        },
      },
      { globalDataDir: path.join(dataDir, 'openspec') }
    );

    const pointerRepo = path.join(tempDir, 'pointer-repo');
    fs.mkdirSync(path.join(pointerRepo, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(pointerRepo, 'openspec', 'config.yaml'), 'store: team-plans\n');

    const result = await runCLI(['list', '--root', pointerRepo, '--json'], {
      cwd: tempDir,
      env,
    });
    expect(result.exitCode).toBe(1);
    const json = parseJson(result);
    expect(json.root).toBeNull();
    expect(json.resolution).toEqual({ state: 'broken', origin: 'root' });
    expect(json.status[0].code).toBe('root_is_store_pointer');
    expect(json.status[0].fix).toContain('--store team-plans');
  });

  it('prevents nested .claude/worktrees/ from escaping into an enclosing checkout openspec/', async () => {
    const parentRepo = path.join(tempDir, 'parent-app');
    createOpenSpecRoot(parentRepo);
    const nestedWt = path.join(parentRepo, '.claude', 'worktrees', 'agent-1');
    fs.mkdirSync(nestedWt, { recursive: true });
    fs.writeFileSync(path.join(nestedWt, '.git'), 'gitdir: ../../.git/worktrees/agent-1\n');

    const result = await runCLI(['list', '--json'], { cwd: nestedWt, env });
    expect(result.exitCode).toBe(1);
    const json = parseJson(result);
    expect(json.root).toBeNull();
    expect(json.resolution).toEqual({ state: 'unconfigured', origin: 'none' });
    expect(json.status[0].code).toBe('no_openspec_root');
  });

  it('emits structured resolution state in JSON failures across list, context, and archive (#2364)', async () => {
    const bareRepo = path.join(tempDir, 'bare-app');
    fs.mkdirSync(bareRepo, { recursive: true });

    const declaredRepo = path.join(tempDir, 'declared-app');
    fs.mkdirSync(path.join(declaredRepo, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(declaredRepo, 'openspec', 'config.yaml'), 'store: missing-team\n');

    // 1. Unconfigured repo across list and instructions create
    const bareList = await runCLI(['list', '--json'], { cwd: bareRepo, env });
    expect(bareList.exitCode).toBe(1);
    expect(parseJson(bareList).resolution).toEqual({ state: 'unconfigured', origin: 'none' });

    const bareCreate = await runCLI(['instructions', 'create', '--json'], { cwd: bareRepo, env });
    expect(bareCreate.exitCode).toBe(1);
    expect(parseJson(bareCreate).resolution).toEqual({ state: 'unconfigured', origin: 'none' });

    // 2. Broken declared store (even with 0 stores registered -> same error code, distinct origin!)
    const declaredList = await runCLI(['list', '--json'], { cwd: declaredRepo, env });
    expect(declaredList.exitCode).toBe(1);
    const declaredJson = parseJson(declaredList);
    expect(declaredJson.status[0].code).toBe('no_registered_stores');
    expect(declaredJson.resolution).toEqual({ state: 'broken', origin: 'declared' });

    const declaredCreate = await runCLI(['instructions', 'create', '--json'], {
      cwd: declaredRepo,
      env,
    });
    expect(declaredCreate.exitCode).toBe(1);
    expect(parseJson(declaredCreate).resolution).toEqual({ state: 'broken', origin: 'declared' });

    // 3. Broken archive root resolution carries resolution metadata too
    const declaredArchive = await runCLI(['archive', 'some-change', '--yes', '--json'], {
      cwd: declaredRepo,
      env,
    });
    expect(declaredArchive.exitCode).toBe(1);
    expect(parseJson(declaredArchive).resolution).toEqual({ state: 'broken', origin: 'declared' });

    // 4. Stale global defaultStore in an unrelated repo -> origin: global_default
    fs.mkdirSync(path.join(configDir, 'openspec'), { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'openspec', 'config.json'),
      JSON.stringify({ defaultStore: 'stale-default' })
    );
    const staleDefaultList = await runCLI(['list', '--json'], { cwd: bareRepo, env });
    expect(staleDefaultList.exitCode).toBe(1);
    const staleDefaultJson = parseJson(staleDefaultList);
    expect(staleDefaultJson.status[0].code).toBe('no_registered_stores');
    expect(staleDefaultJson.resolution).toEqual({ state: 'broken', origin: 'global_default' });

    // 5. Explicit --store failure -> origin: store
    const explicitStoreList = await runCLI(['list', '--store', 'missing-explicit', '--json'], {
      cwd: bareRepo,
      env,
    });
    expect(explicitStoreList.exitCode).toBe(1);
    expect(parseJson(explicitStoreList).resolution).toEqual({ state: 'broken', origin: 'store' });
  });

  it('produces consistent behavior when targeting the same location via nearest, --root, --store, and declared', async () => {
    // 1. Legacy config-less OpenSpec root works via both nearest and --root.
    const legacyRoot = path.join(tempDir, 'legacy-repo');
    fs.mkdirSync(path.join(legacyRoot, 'openspec', 'changes', 'legacy-change'), {
      recursive: true,
    });
    fs.mkdirSync(path.join(legacyRoot, 'openspec', 'specs'), { recursive: true });
    const callerDir = path.join(tempDir, 'caller-elsewhere');
    fs.mkdirSync(callerDir, { recursive: true });

    const legacyNearest = await runCLI(['list', '--json'], { cwd: legacyRoot, env });
    const legacyByRoot = await runCLI(['list', '--root', legacyRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(legacyNearest.exitCode).toBe(0);
    expect(legacyByRoot.exitCode).toBe(0);
    expect(parseJson(legacyByRoot).changes.map((c: any) => c.name)).toEqual(
      parseJson(legacyNearest).changes.map((c: any) => c.name)
    );

    // 2. Registered root targeted from inside via nearest vs --root keeps identical repo-local actionContext.
    const storeRoot = path.join(tempDir, 'shared-plans');
    createOpenSpecRoot(storeRoot, 'schema: spec-driven\nstore: stray-pointer\n');
    await writeStoreMetadataState(storeRoot, { version: 1, id: 'shared-plans' });
    fs.mkdirSync(path.join(storeRoot, 'openspec', 'changes', 'demo'), { recursive: true });
    await writeStoreRegistryState(
      {
        version: 1,
        stores: { 'shared-plans': { backend: { type: 'git', local_path: storeRoot } } },
      },
      { globalDataDir: path.join(dataDir, 'openspec') }
    );

    const statusNearest = await runCLI(['status', '--change', 'demo', '--json'], {
      cwd: storeRoot,
      env,
    });
    const statusSelfRoot = await runCLI(
      ['status', '--change', 'demo', '--root', storeRoot, '--json'],
      { cwd: storeRoot, env }
    );
    expect(statusNearest.exitCode).toBe(0);
    expect(statusSelfRoot.exitCode).toBe(0);
    expect(parseJson(statusSelfRoot).actionContext).toEqual(parseJson(statusNearest).actionContext);

    // 3. Targeting from a declaring app repo via declared, --store, and --root gives identical allowedEditRoots.
    const appRepo = path.join(tempDir, 'declaring-app');
    fs.mkdirSync(path.join(appRepo, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(appRepo, 'openspec', 'config.yaml'), 'store: shared-plans\n');

    const statusDeclared = await runCLI(['status', '--change', 'demo', '--json'], {
      cwd: appRepo,
      env,
    });
    const statusByStore = await runCLI(
      ['status', '--change', 'demo', '--store', 'shared-plans', '--json'],
      { cwd: appRepo, env }
    );
    const statusByRoot = await runCLI(
      ['status', '--change', 'demo', '--root', storeRoot, '--json'],
      { cwd: appRepo, env }
    );
    expect(parseJson(statusByStore).actionContext.allowedEditRoots).toEqual([appRepo, storeRoot]);
    expect(parseJson(statusByRoot).actionContext.allowedEditRoots).toEqual(
      parseJson(statusDeclared).actionContext.allowedEditRoots
    );

    // 4. doctor --root checks both-shapes pointers identically to nearest doctor.
    const doctorNearest = await runCLI(['doctor', '--json'], { cwd: storeRoot, env });
    const doctorByRoot = await runCLI(['doctor', '--root', storeRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(doctorNearest.exitCode).toBe(0);
    expect(doctorByRoot.exitCode).toBe(0);
    expect(parseJson(doctorByRoot).status.map((d: any) => d.code)).toEqual(
      parseJson(doctorNearest).status.map((d: any) => d.code)
    );

    // 5. --root does not stamp a mismatched store_id when store.yaml disagrees with registry.
    await writeStoreMetadataState(storeRoot, { version: 1, id: 'different-id' });
    const mismatchedRoot = await runCLI(['list', '--root', storeRoot, '--json'], {
      cwd: callerDir,
      env,
    });
    expect(mismatchedRoot.exitCode).toBe(0);
    expect(parseJson(mismatchedRoot).root.store_id).toBeUndefined();
  });
});
