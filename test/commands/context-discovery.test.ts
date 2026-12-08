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

describe('multi-location planning discovery (`openspec context --all`) (#2357)', () => {
  let tempDir: string;
  let env: NodeJS.ProcessEnv;
  let teamStore: string;
  let platformStore: string;

  beforeEach(async () => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-discovery-'))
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

    teamStore = path.join(tempDir, 'team-plans');
    platformStore = path.join(tempDir, 'platform-specs');

    expect(
      (await runCLI(['store', 'setup', 'team-plans', '--path', teamStore, '--json'], { cwd: tempDir, env })).exitCode
    ).toBe(0);
    expect(
      (await runCLI(['store', 'setup', 'platform-specs', '--path', platformStore, '--json'], { cwd: tempDir, env })).exitCode
    ).toBe(0);

    // Seed specs in each store so agents can discover relevant specs across locations
    fs.mkdirSync(path.join(teamStore, 'openspec', 'specs', 'checkout'), { recursive: true });
    fs.writeFileSync(
      path.join(teamStore, 'openspec', 'specs', 'checkout', 'spec.md'),
      '# Checkout Specification\n\n## Purpose\nCart, payment, and refund flows.\n\n## Requirements\n'
    );
    git(teamStore, ['add', '-A']);
    git(teamStore, ['commit', '-m', 'Add checkout spec']);

    fs.mkdirSync(path.join(platformStore, 'openspec', 'specs', 'identity'), { recursive: true });
    fs.writeFileSync(
      path.join(platformStore, 'openspec', 'specs', 'identity', 'spec.md'),
      '# Identity Specification\n\n## Purpose\nSingle sign-on and federated authentication.\n\n## Requirements\n'
    );
    git(platformStore, ['add', '-A']);
    git(platformStore, ['commit', '-m', 'Add identity spec']);
  });

  afterEach(() => {
    // Restore permissions in case a read-only test changed them
    try {
      fs.chmodSync(platformStore, 0o755);
    } catch {
      // Ignore
    }
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('discovers connected stores, specs, and active changes inside Git worktrees from an uninitialized repo', async () => {
    const freshRepo = path.join(tempDir, 'web-app');
    fs.mkdirSync(freshRepo, { recursive: true });
    git(freshRepo, ['init', '-b', 'main']);
    fs.writeFileSync(path.join(freshRepo, 'README.md'), '# Web App\n');
    git(freshRepo, ['add', '-A']);
    git(freshRepo, ['commit', '-m', 'Init']);

    // An agent creates a standard Git worktree of platform-specs and scaffolds a change via --root
    const platformWorktree = path.join(tempDir, 'platform-wt-sso');
    git(platformStore, ['worktree', 'add', '-b', 'plan/add-sso', platformWorktree, 'HEAD']);
    const createSso = await runCLI(['new', 'change', 'add-sso', '--root', platformWorktree, '--json'], {
      cwd: freshRepo,
      env,
    });
    expect(createSso.exitCode).toBe(0);

    // Run discovery from freshRepo (no local openspec/!)
    const res = await runCLI(['context', '--all', '--json'], { cwd: freshRepo, env });
    expect(res.exitCode).toBe(0);
    const data = JSON.parse(res.stdout);

    expect(data.cwd).toBe(freshRepo);
    // Multiple stores and no local root/pointer -> defaultLocation is null (ambiguous)
    expect(data.defaultLocation).toBeNull();
    expect(data.locations.map((l: any) => l.id).sort()).toEqual(['platform-specs', 'team-plans']);

    const platform = data.locations.find((l: any) => l.id === 'platform-specs');
    expect(platform.accessible).toBe(true);
    expect(platform.writable).toBe(true);
    expect(platform.healthy).toBe(true);
    expect(platform.worktrees).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: platformWorktree, branch: 'plan/add-sso' }),
      ])
    );
    expect(platform.specs).toEqual([
      { id: 'identity', summary: 'Single sign-on and federated authentication.' },
    ]);
    expect(platform.changes).toEqual([
      expect.objectContaining({
        name: 'add-sso',
        rootPath: platformWorktree,
        isWorktree: true,
        branch: 'plan/add-sso',
      }),
    ]);

    const team = data.locations.find((l: any) => l.id === 'team-plans');
    expect(team.specs).toEqual([
      { id: 'checkout', summary: 'Cart, payment, and refund flows.' },
    ]);
    expect(team.changes).toEqual([]);
  }, 20_000);

  it('reports every modified checkout honestly when the same change exists in multiple worktrees', async () => {
    const wtA = path.join(tempDir, 'team-wt-a');
    const wtB = path.join(tempDir, 'team-wt-b');
    git(teamStore, ['worktree', 'add', '-b', 'plan/shared-a', wtA, 'HEAD']);
    git(teamStore, ['worktree', 'add', '-b', 'plan/shared-b', wtB, 'HEAD']);

    expect(
      (await runCLI(['new', 'change', 'billing-v2', '--root', wtA, '--json'], { cwd: tempDir, env })).exitCode
    ).toBe(0);
    expect(
      (await runCLI(['new', 'change', 'billing-v2', '--root', wtB, '--json'], { cwd: tempDir, env })).exitCode
    ).toBe(0);

    const res = await runCLI(['context', '--all', '--json'], { cwd: tempDir, env });
    expect(res.exitCode).toBe(0);
    const data = JSON.parse(res.stdout);
    const team = data.locations.find((l: any) => l.id === 'team-plans');
    const matches = team.changes.filter((c: any) => c.name === 'billing-v2');
    expect(matches.map((c: any) => c.rootPath).sort()).toEqual([wtA, wtB].sort());
  }, 20_000);

  it('identifies declared store defaultLocation while keeping other connected locations discoverable', async () => {
    const pointerRepo = path.join(tempDir, 'storefront');
    fs.mkdirSync(path.join(pointerRepo, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(pointerRepo, 'openspec', 'config.yaml'), 'store: team-plans\n');

    const res = await runCLI(['context', '--all', '--json'], { cwd: pointerRepo, env });
    expect(res.exitCode).toBe(0);
    const data = JSON.parse(res.stdout);

    expect(data.defaultLocation).toEqual({
      id: 'team-plans',
      kind: 'store',
      path: teamStore,
      reason: 'declared',
    });
    expect(data.locations.find((l: any) => l.id === 'team-plans').isDeclaredByCurrentRepo).toBe(true);
    // platform-specs is still visible for cross-location discovery
    expect(data.locations.find((l: any) => l.id === 'platform-specs').specs).toEqual([
      { id: 'identity', summary: 'Single sign-on and federated authentication.' },
    ]);
  }, 20_000);

  it('includes local repo alongside connected stores and deduplicates when cwd is a store itself', async () => {
    const localRepo = path.join(tempDir, 'billing-svc');
    createOpenSpecRoot(localRepo);
    fs.mkdirSync(path.join(localRepo, 'openspec', 'specs', 'invoices'), { recursive: true });
    fs.writeFileSync(
      path.join(localRepo, 'openspec', 'specs', 'invoices', 'spec.md'),
      '# Invoices\n\n## Purpose\nInvoice generation.\n\n## Requirements\n'
    );

    const resLocal = await runCLI(['context', '--all', '--json'], { cwd: localRepo, env });
    expect(resLocal.exitCode).toBe(0);
    const localData = JSON.parse(resLocal.stdout);
    expect(localData.defaultLocation).toEqual({
      id: 'local',
      kind: 'local',
      path: localRepo,
      reason: 'nearest',
    });
    expect(localData.locations.map((l: any) => l.id)).toEqual([
      'local',
      'platform-specs',
      'team-plans',
    ]);

    // From inside team-plans itself: deduplicated (no duplicate 'local' entry!)
    const resStore = await runCLI(['context', '--all', '--json'], { cwd: teamStore, env });
    expect(resStore.exitCode).toBe(0);
    const storeData = JSON.parse(resStore.stdout);
    expect(storeData.defaultLocation).toEqual({
      id: 'team-plans',
      kind: 'store',
      path: teamStore,
      reason: 'nearest',
    });
    expect(storeData.locations.map((l: any) => l.id).sort()).toEqual(['platform-specs', 'team-plans']);
    expect(storeData.locations.find((l: any) => l.id === 'team-plans').isCurrentRepo).toBe(true);
  }, 20_000);

  it('reports missing, unwritable, and invalid-pointer diagnostics cleanly without crashing', async () => {
    // Delete teamStore directory to simulate missing checkout
    fs.rmSync(teamStore, { recursive: true, force: true });

    // Create a repo with an unregistered store pointer
    const brokenRepo = path.join(tempDir, 'broken-repo');
    fs.mkdirSync(path.join(brokenRepo, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(brokenRepo, 'openspec', 'config.yaml'), 'store: ghost-store\n');

    const res = await runCLI(['context', '--all', '--json'], { cwd: brokenRepo, env });
    expect(res.exitCode).toBe(0);
    const data = JSON.parse(res.stdout);

    expect(data.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'declared_store_unregistered' }),
      ])
    );

    const missingLoc = data.locations.find((l: any) => l.id === 'team-plans');
    expect(missingLoc.accessible).toBe(false);
    expect(missingLoc.writable).toBe(false);
    expect(missingLoc.healthy).toBe(false);
    expect(missingLoc.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'location_missing' })])
    );

    // Human mode also prints cleanly without throwing
    const humanRes = await runCLI(['context', '--all'], { cwd: brokenRepo, env });
    expect(humanRes.exitCode).toBe(0);
    expect(humanRes.stdout).toContain('platform-specs');
    expect(humanRes.stdout).toContain('inaccessible');
  }, 20_000);

  it('leaves defaultLocation null when cwd has no openspec/ and no global defaultStore is set (no phantom only_store)', async () => {
    // Unregister platform-specs so only team-plans remains
    const unreg = await runCLI(['store', 'unregister', 'platform-specs', '--json'], {
      cwd: tempDir,
      env,
    });
    expect(unreg.exitCode).toBe(0);

    const plainDir = path.join(tempDir, 'plain-code');
    fs.mkdirSync(plainDir, { recursive: true });

    const res = await runCLI(['context', '--all', '--json'], { cwd: plainDir, env });
    expect(res.exitCode).toBe(0);
    const data = JSON.parse(res.stdout);
    // Aligns with resolveOpenSpecRoot: normal CLI commands refuse implicit store selection
    expect(data.defaultLocation).toBeNull();
    expect(data.locations.map((l: any) => l.id)).toEqual(['team-plans']);
  }, 20_000);

  it('discovers sibling worktrees symmetrically whether invoked from primary checkout or a linked worktree', async () => {
    const localRepo = path.join(tempDir, 'local-app');
    fs.mkdirSync(localRepo, { recursive: true });
    git(localRepo, ['init', '-b', 'main']);
    createOpenSpecRoot(localRepo);
    git(localRepo, ['add', '-A']);
    git(localRepo, ['commit', '-m', 'Init local OpenSpec']);

    const wt1 = path.join(tempDir, 'local-app-wt-1');
    const wt2 = path.join(tempDir, 'local-app-wt-2');
    git(localRepo, ['worktree', 'add', '-b', 'feat/a', wt1, 'HEAD']);
    git(localRepo, ['worktree', 'add', '-b', 'feat/b', wt2, 'HEAD']);

    expect(
      (await runCLI(['new', 'change', 'feat-a', '--root', wt1, '--json'], { cwd: tempDir, env })).exitCode
    ).toBe(0);
    expect(
      (await runCLI(['new', 'change', 'feat-b', '--root', wt2, '--json'], { cwd: tempDir, env })).exitCode
    ).toBe(0);

    const fromPrimary = JSON.parse(
      (await runCLI(['context', '--all', '--json'], { cwd: localRepo, env })).stdout
    );
    const fromLinked = JSON.parse(
      (await runCLI(['context', '--all', '--json'], { cwd: wt1, env })).stdout
    );

    const primaryLocal = fromPrimary.locations.find((l: any) => l.id === 'local');
    const linkedLocal = fromLinked.locations.find((l: any) => l.id === 'local');

    expect(primaryLocal.changes.map((c: any) => ({ name: c.name, rootPath: c.rootPath, branch: c.branch }))).toEqual(
      linkedLocal.changes.map((c: any) => ({ name: c.name, rootPath: c.rootPath, branch: c.branch }))
    );
    expect(linkedLocal.worktrees.map((w: any) => w.path).sort()).toEqual([wt1, wt2].sort());
  }, 25_000);

  it('deduplicates a linked Git worktree of a registered store without adding a duplicate local location', async () => {
    const storeWt = path.join(tempDir, 'team-plans-wt');
    git(teamStore, ['worktree', 'add', '-b', 'plan/wt-test', storeWt, 'HEAD']);
    expect(
      (await runCLI(['new', 'change', 'wt-change', '--root', storeWt, '--json'], { cwd: tempDir, env })).exitCode
    ).toBe(0);

    const res = await runCLI(['context', '--all', '--json'], { cwd: storeWt, env });
    expect(res.exitCode).toBe(0);
    const data = JSON.parse(res.stdout);

    expect(data.locations.map((l: any) => l.id).sort()).toEqual(['platform-specs', 'team-plans']);
    expect(data.locations.find((l: any) => l.id === 'team-plans').isCurrentRepo).toBe(true);
    expect(data.defaultLocation).toEqual({
      id: 'team-plans',
      kind: 'store',
      path: storeWt,
      reason: 'nearest',
    });
  }, 20_000);

  it('rejects conflicting --all + --root / --store flags and degrades gracefully on non-directory store path', async () => {
    const conflictRoot = await runCLI(['context', '--all', '--root', teamStore, '--json'], {
      cwd: tempDir,
      env,
    });
    expect(conflictRoot.exitCode).toBe(1);
    expect(JSON.parse(conflictRoot.stdout).status[0].code).toBe('context_invalid_options');

    const conflictStore = await runCLI(['context', '--all', '--store', 'team-plans', '--json'], {
      cwd: tempDir,
      env,
    });
    expect(conflictStore.exitCode).toBe(1);
    expect(JSON.parse(conflictStore.stdout).status[0].code).toBe('context_invalid_options');

    // Replace platformStore directory with a regular file — must degrade to diagnostic, not crash
    fs.rmSync(platformStore, { recursive: true, force: true });
    fs.writeFileSync(platformStore, 'not-a-directory\n');

    const res = await runCLI(['context', '--all', '--json'], { cwd: tempDir, env });
    expect(res.exitCode).toBe(0);
    const data = JSON.parse(res.stdout);
    const brokenLoc = data.locations.find((l: any) => l.id === 'platform-specs');
    expect(brokenLoc.accessible).toBe(false);
    expect(brokenLoc.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'location_not_directory' })])
    );
  }, 20_000);
});
