import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  writeStoreMetadataState,
  writeStoreRegistryState,
} from '../../src/core/store/index.js';
import { runCLI } from '../helpers/run-cli.js';

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, {
    cwd,
    stdio: 'ignore',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
}

function createOpenSpecRoot(dir: string, config = 'schema: spec-driven\n'): void {
  fs.mkdirSync(path.join(dir, 'openspec', 'specs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'openspec', 'changes', 'archive'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'openspec', 'config.yaml'), config);
}

function writeSpec(root: string, id: string, purpose: string): void {
  const dir = path.join(root, 'openspec', 'specs', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'spec.md'),
    `# ${id}\n\n## Purpose\n${purpose}\n\n## Requirements\n\n### Requirement: Core\nThe system SHALL work.\n`
  );
}

function writeChange(root: string, name: string, tasksContent?: string): void {
  const dir = path.join(root, 'openspec', 'changes', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.openspec.yaml'), 'schema: spec-driven\n');
  if (tasksContent !== undefined) {
    fs.writeFileSync(path.join(dir, 'tasks.md'), tasksContent);
  }
}

function parseJson(result: { stdout: string; stderr: string; command: string }): any {
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(
      `Invalid JSON from ${result.command}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}\n${String(error)}`
    );
  }
}

describe('openspec roots discovery and beta deprecations', () => {
  let tempDir: string;
  let dataDir: string;
  let configDir: string;
  let globalDataDir: string;
  let env: Record<string, string>;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-roots-')));
    dataDir = path.join(tempDir, 'xdg-data');
    configDir = path.join(tempDir, 'xdg-config');
    globalDataDir = path.join(dataDir, 'openspec');
    env = {
      XDG_DATA_HOME: dataDir,
      XDG_CONFIG_HOME: configDir,
      OPENSPEC_TELEMETRY: '0',
    };
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('orders declared, referenced, and available roots with compact non-redundant output', async () => {
    const teamPlans = path.join(tempDir, 'team-plans');
    const upstreamSpecs = path.join(tempDir, 'upstream-specs');
    const unrelatedStore = path.join(tempDir, 'unrelated-store');

    fs.mkdirSync(teamPlans, { recursive: true });
    git(teamPlans, ['init', '-b', 'main']);
    createOpenSpecRoot(
      teamPlans,
      'schema: spec-driven\nreferences:\n  - upstream-specs\n'
    );
    writeSpec(teamPlans, 'auth', 'Handles user authentication.');
    writeChange(teamPlans, 'main-change', '- [x] Done\n- [ ] Next\n');
    await writeStoreMetadataState(teamPlans, { version: 1, id: 'team-plans' });
    git(teamPlans, ['add', '.']);
    git(teamPlans, ['commit', '-m', 'init team plans']);

    const teamPlansWt = path.join(tempDir, 'team-plans-sso');
    git(teamPlans, ['worktree', 'add', teamPlansWt, '-b', 'feat/add-sso']);
    writeChange(teamPlansWt, 'add-sso', '- [x] First\n- [x] Second\n');

    createOpenSpecRoot(upstreamSpecs);
    writeSpec(upstreamSpecs, 'tokens', 'Shared OAuth token format.');
    await writeStoreMetadataState(upstreamSpecs, { version: 1, id: 'upstream-specs' });

    createOpenSpecRoot(unrelatedStore);
    await writeStoreMetadataState(unrelatedStore, { version: 1, id: 'unrelated-store' });

    await writeStoreRegistryState(
      {
        version: 1,
        stores: {
          'team-plans': { backend: { type: 'git', local_path: teamPlans } },
          'upstream-specs': { backend: { type: 'git', local_path: upstreamSpecs } },
          'unrelated-store': { backend: { type: 'git', local_path: unrelatedStore } },
        },
      },
      { globalDataDir }
    );

    const appRepo = path.join(tempDir, 'app-repo');
    fs.mkdirSync(path.join(appRepo, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(appRepo, 'openspec', 'config.yaml'), 'store: team-plans\n');

    const result = await runCLI(['roots', '--changes', '--specs', '--json'], {
      cwd: appRepo,
      env,
    });
    expect(result.exitCode).toBe(0);
    const json = parseJson(result);

    expect(json.resolution).toEqual({
      state: 'resolved',
      origin: 'declared',
      path: teamPlans,
      store_id: 'team-plans',
      declared_from: appRepo,
    });

    expect(json.roots.map((r: any) => [r.relationship, r.store_id])).toEqual([
      ['declared', 'team-plans'],
      ['referenced', 'upstream-specs'],
      ['available', 'unrelated-store'],
    ]);

    const declared = json.roots[0];
    expect(declared.healthy).toBe(true);
    expect(declared.branch).toBe('main');
    expect(declared.references).toEqual(['upstream-specs']);
    // Changes live on each worktree when multiple worktrees exist (no top-level duplication).
    expect(declared.changes).toBeUndefined();
    expect(declared.worktrees).toHaveLength(2);
    const wtByPath = Object.fromEntries(declared.worktrees.map((w: any) => [w.path, w]));
    expect(wtByPath[teamPlans].changes).toEqual([
      { name: 'main-change', status: 'in-progress', completed_tasks: 1, total_tasks: 2 },
    ]);
    expect(wtByPath[teamPlansWt].branch).toBe('feat/add-sso');
    expect(wtByPath[teamPlansWt].changes).toEqual([
      { name: 'add-sso', status: 'complete', completed_tasks: 2, total_tasks: 2 },
      { name: 'main-change', status: 'in-progress', completed_tasks: 1, total_tasks: 2 },
    ]);
    expect(declared.specs).toEqual([{ id: 'auth', summary: 'Handles user authentication.' }]);

    // Non-Git single-checkout roots omit `branch`, `worktrees`, and empty `references`.
    const upstream = json.roots[1];
    expect(upstream.branch).toBeUndefined();
    expect(upstream.worktrees).toBeUndefined();
    expect(upstream.references).toBeUndefined();
    expect(upstream.changes).toEqual([]);
    expect(upstream.specs).toEqual([{ id: 'tokens', summary: 'Shared OAuth token format.' }]);

    // Human mode renders cleanly with worktrees, changes, and specs.
    const human = await runCLI(['roots', '--changes', '--specs'], { cwd: appRepo, env });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain('OpenSpec roots (3)');
    expect(human.stdout).toContain('[declared] team-plans');
    expect(human.stdout).toContain('[referenced] upstream-specs');
    expect(human.stdout).toContain('[available] unrelated-store');
    expect(human.stdout).toContain('[feat/add-sso]');
    expect(human.stdout).toContain('add-sso (complete, 2/2 tasks)');
  });

  it('is symmetric when invoked inside a linked Git worktree of a standalone planning repo', async () => {
    const planningRepo = path.join(tempDir, 'planning-repo');
    fs.mkdirSync(planningRepo, { recursive: true });
    git(planningRepo, ['init', '-b', 'main']);
    createOpenSpecRoot(planningRepo);
    await writeStoreMetadataState(planningRepo, { version: 1, id: 'planning-repo' });
    git(planningRepo, ['add', '.']);
    git(planningRepo, ['commit', '-m', 'init']);

    const linkedWt = path.join(tempDir, 'planning-repo-wt');
    git(planningRepo, ['worktree', 'add', linkedWt, '-b', 'feat/independent-plan']);
    writeChange(linkedWt, 'independent-plan');

    await writeStoreRegistryState(
      {
        version: 1,
        stores: {
          'planning-repo': { backend: { type: 'git', local_path: planningRepo } },
        },
      },
      { globalDataDir }
    );

    const result = await runCLI(['roots', '--changes', '--json'], { cwd: linkedWt, env });
    expect(result.exitCode).toBe(0);
    const json = parseJson(result);

    expect(json.resolution).toEqual({
      state: 'resolved',
      origin: 'nearest',
      path: linkedWt,
      store_id: 'planning-repo',
    });
    expect(json.roots).toHaveLength(1);
    expect(json.roots[0].relationship).toBe('current');
    expect(json.roots[0].path).toBe(linkedWt);
    expect(json.roots[0].branch).toBe('feat/independent-plan');
    expect(json.roots[0].store_id).toBe('planning-repo');
    expect(json.roots[0].worktrees.find((w: any) => w.path === linkedWt).current).toBe(true);
    expect(json.roots[0].worktrees.find((w: any) => w.path === planningRepo).current).toBe(false);
  });

  it('exits 0 with structured diagnostics on unconfigured dirs, broken pointers, and unhealthy roots', async () => {
    const healthyStore = path.join(tempDir, 'healthy-store');
    const missingStore = path.join(tempDir, 'missing-store');
    createOpenSpecRoot(healthyStore);
    await writeStoreMetadataState(healthyStore, { version: 1, id: 'healthy-store' });

    await writeStoreRegistryState(
      {
        version: 1,
        stores: {
          'healthy-store': { backend: { type: 'git', local_path: healthyStore } },
          'missing-store': { backend: { type: 'git', local_path: missingStore } },
        },
      },
      { globalDataDir }
    );

    // 1. Bare unconfigured directory: exits 0, lists available stores including unhealthy one.
    const bareDir = path.join(tempDir, 'bare-dir');
    fs.mkdirSync(bareDir, { recursive: true });
    const bareResult = await runCLI(['roots', '--json'], { cwd: bareDir, env });
    expect(bareResult.exitCode).toBe(0);
    const bareJson = parseJson(bareResult);
    expect(bareJson.resolution).toEqual({ state: 'unconfigured', origin: 'none' });
    expect(bareJson.status).toEqual([]);
    expect(bareJson.roots.map((r: any) => r.store_id)).toEqual(['healthy-store', 'missing-store']);
    expect(bareJson.roots[1].healthy).toBe(false);
    expect(bareJson.roots[1].status[0].code).toBe('openspec_store_root_missing');

    // 2. Broken declared pointer: exits 0 with structured broken resolution + diagnostic.
    const brokenRepo = path.join(tempDir, 'broken-repo');
    fs.mkdirSync(path.join(brokenRepo, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(brokenRepo, 'openspec', 'config.yaml'), 'store: ghost-store\n');
    const brokenResult = await runCLI(['roots', '--json'], { cwd: brokenRepo, env });
    expect(brokenResult.exitCode).toBe(0);
    const brokenJson = parseJson(brokenResult);
    expect(brokenJson.resolution).toEqual({
      state: 'broken',
      origin: 'declared',
    });
    expect(brokenJson.status[0]).toEqual(
      expect.objectContaining({ severity: 'error', code: 'unknown_store' })
    );
    expect(brokenJson.roots).toHaveLength(2);
  });

  it('emits human-mode deprecation warnings for context, workset, and config set defaultStore without polluting JSON', async () => {
    const projectDir = path.join(tempDir, 'local-project');
    createOpenSpecRoot(projectDir);

    const contextHuman = await runCLI(['context'], { cwd: projectDir, env });
    expect(contextHuman.exitCode).toBe(0);
    expect(contextHuman.stderr).toContain('"openspec context" is deprecated');
    expect(contextHuman.stderr).toContain('openspec roots');

    const contextJson = await runCLI(['context', '--json'], { cwd: projectDir, env });
    expect(contextJson.exitCode).toBe(0);
    expect(parseJson(contextJson).root.path).toBe(projectDir);

    const worksetHuman = await runCLI(['workset', 'list'], { cwd: projectDir, env });
    expect(worksetHuman.exitCode).toBe(0);
    expect(worksetHuman.stderr).toContain('"openspec workset" is deprecated');

    const worksetJson = await runCLI(['workset', 'list', '--json'], { cwd: projectDir, env });
    expect(worksetJson.exitCode).toBe(0);
    expect(parseJson(worksetJson).worksets).toEqual([]);

    const defaultStoreSet = await runCLI(['config', 'set', 'defaultStore', 'team-plans'], {
      cwd: projectDir,
      env,
    });
    expect(defaultStoreSet.exitCode).toBe(0);
    expect(defaultStoreSet.stderr).toContain('"defaultStore" is deprecated');
  });
});
