import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { getGlobalDataDir, registerStore } from '../../src/core/index.js';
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

function initGitRepo(dir: string, initialFiles: Record<string, string> = {}): void {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-b', 'main']);
  for (const [rel, content] of Object.entries(initialFiles)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-m', 'Initial commit']);
}

function writeDeltaSpec(changeDir: string, capability: string, requirementTitle: string): void {
  const specPath = path.join(changeDir, 'specs', capability, 'spec.md');
  fs.mkdirSync(path.dirname(specPath), { recursive: true });
  fs.writeFileSync(
    specPath,
    `## ADDED Requirements

### Requirement: ${requirementTitle}
The system SHALL support ${requirementTitle.toLowerCase()}.

#### Scenario: Basic behavior
- **WHEN** a user invokes ${requirementTitle.toLowerCase()}
- **THEN** the operation succeeds
`
  );
}

describe('isolated change workspaces on external Git stores (#2357)', () => {
  let tempDir: string;
  let globalDataDir: string;
  let env: NodeJS.ProcessEnv;
  let storeRoot: string;
  let storeRemote: string;
  let codeRepo: string;
  let worktreeA: string;
  let worktreeB: string;

  beforeEach(async () => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-store-wt-'))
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
    globalDataDir = getGlobalDataDir({ env });

    // Bare remote for the external planning store so we can test pushing separate PR branches
    storeRemote = path.join(tempDir, 'team-plans.git');
    fs.mkdirSync(storeRemote, { recursive: true });
    git(storeRemote, ['init', '--bare', '-b', 'main']);

    // External Git-backed planning store
    storeRoot = path.join(tempDir, 'team-plans');
    const setupRes = await runCLI(['store', 'setup', 'team-plans', '--path', storeRoot, '--json'], {
      cwd: tempDir,
      env,
    });
    expect(setupRes.exitCode).toBe(0);
    git(storeRoot, ['branch', '-M', 'main']);
    git(storeRoot, ['remote', 'add', 'origin', storeRemote]);
    git(storeRoot, ['push', '-u', 'origin', 'main']);

    // Code repo pointing to team-plans, plus two coding-tool-style worktrees
    codeRepo = path.join(tempDir, 'web-app');
    initGitRepo(codeRepo, {
      'README.md': '# Web App\n',
      'openspec/config.yaml': 'schema: spec-driven\nstore: team-plans\n',
    });

    worktreeA = path.join(tempDir, 'wt-sso');
    worktreeB = path.join(tempDir, 'wt-refunds');
    git(codeRepo, ['worktree', 'add', '-b', 'feat/sso', worktreeA, 'main']);
    git(codeRepo, ['worktree', 'add', '-b', 'feat/refunds', worktreeB, 'main']);
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('isolates parallel changes from separate code worktrees with zero interference and separate pushable PR branches', async () => {
    // Worktree A creates add-sso
    const createSso = await runCLI(['new', 'change', 'add-sso', '--json'], {
      cwd: worktreeA,
      env,
    });
    expect(createSso.exitCode).toBe(0);
    const ssoPayload = JSON.parse(createSso.stdout);
    expect(ssoPayload.change.isolated).toBe(true);
    expect(ssoPayload.change.branch).toBe('openspec/add-sso');
    expect(ssoPayload.root.isolated).toBe(true);
    expect(ssoPayload.root.primary_path).toBe(storeRoot);
    expect(ssoPayload.root.store_id).toBe('team-plans');
    const ssoWorktree = ssoPayload.root.path;
    expect(ssoWorktree).toBe(path.join(storeRoot, '.openspec-store', 'worktrees', 'add-sso'));

    // Worktree B creates add-refunds concurrently against the SAME store
    const createRefunds = await runCLI(['new', 'change', 'add-refunds', '--json'], {
      cwd: worktreeB,
      env,
    });
    expect(createRefunds.exitCode).toBe(0);
    const refundsPayload = JSON.parse(createRefunds.stdout);
    expect(refundsPayload.change.isolated).toBe(true);
    expect(refundsPayload.change.branch).toBe('openspec/add-refunds');
    const refundsWorktree = refundsPayload.root.path;
    expect(refundsWorktree).toBe(path.join(storeRoot, '.openspec-store', 'worktrees', 'add-refunds'));

    // Primary store checkout stays 100% clean on main (worktrees dir is excluded via .git/info/exclude)
    expect(git(storeRoot, ['status', '--porcelain'])).toBe('');
    expect(git(storeRoot, ['symbolic-ref', '--short', 'HEAD'])).toBe('main');

    // Author independent artifacts in each change worktree
    fs.writeFileSync(
      path.join(ssoPayload.change.path, 'proposal.md'),
      '# Change: Add SSO\n\n## Why\nUsers need single sign-on.\n\n## What Changes\n- Add SSO login support\n'
    );
    fs.writeFileSync(path.join(ssoPayload.change.path, 'tasks.md'), '- [x] Implement SSO\n');
    writeDeltaSpec(ssoPayload.change.path, 'auth', 'SSO Login');

    fs.writeFileSync(
      path.join(refundsPayload.change.path, 'proposal.md'),
      '# Change: Add Refunds\n\n## Why\nCustomers need self-serve refunds.\n\n## What Changes\n- Add refund processing\n'
    );
    fs.writeFileSync(path.join(refundsPayload.change.path, 'tasks.md'), '- [ ] Implement Refunds\n');
    writeDeltaSpec(refundsPayload.change.path, 'billing', 'Refund Processing');

    // Neither worktree sees the other's uncommitted change
    expect(fs.existsSync(path.join(ssoWorktree, 'openspec', 'changes', 'add-refunds'))).toBe(false);
    expect(fs.existsSync(path.join(refundsWorktree, 'openspec', 'changes', 'add-sso'))).toBe(false);

    // Every normal command from ANY worktree (or fresh session in main codeRepo) routes deterministically
    const listRes = await runCLI(['list', '--json'], { cwd: codeRepo, env });
    expect(listRes.exitCode).toBe(0);
    const listed = JSON.parse(listRes.stdout).changes;
    expect(listed.map((c: any) => c.name).sort()).toEqual(['add-refunds', 'add-sso']);
    const listedSso = listed.find((c: any) => c.name === 'add-sso');
    expect(listedSso.isolated).toBe(true);
    expect(listedSso.branch).toBe('openspec/add-sso');
    expect(listedSso.completedTasks).toBe(1);
    expect(listedSso.totalTasks).toBe(1);

    const statusSso = await runCLI(['status', '--change', 'add-sso', '--json'], {
      cwd: codeRepo,
      env,
    });
    expect(statusSso.exitCode).toBe(0);
    const statusSsoJson = JSON.parse(statusSso.stdout);
    expect(statusSsoJson.changeRoot).toBe(ssoPayload.change.path);
    expect(statusSsoJson.root.path).toBe(ssoWorktree);
    expect(statusSsoJson.root.branch).toBe('openspec/add-sso');

    const applySso = await runCLI(['instructions', 'apply', '--change', 'add-sso', '--json'], {
      cwd: codeRepo,
      env,
    });
    expect(applySso.exitCode).toBe(0);
    const applySsoJson = JSON.parse(applySso.stdout);
    expect(applySsoJson.changeDir).toBe(ssoPayload.change.path);
    expect(applySsoJson.state).toBe('all_done');

    const showSso = await runCLI(['show', 'add-sso', '--json'], { cwd: codeRepo, env });
    expect(showSso.exitCode).toBe(0);
    expect(JSON.parse(showSso.stdout).root.path).toBe(ssoWorktree);

    const valAll = await runCLI(['validate', '--changes', '--json'], { cwd: codeRepo, env });
    expect(valAll.exitCode).toBe(0);
    const valItems = JSON.parse(valAll.stdout).items;
    expect(valItems.map((i: any) => i.id).sort()).toEqual(['add-refunds', 'add-sso']);
    expect(valItems.every((i: any) => i.valid)).toBe(true);

    // Archive add-sso: updates specs & moves change ONLY inside ssoWorktree, preserves worktree, leaves refunds untouched
    const archiveSso = await runCLI(['archive', 'add-sso', '-y', '--json'], {
      cwd: worktreeA,
      env,
    });
    expect(archiveSso.exitCode).toBe(0);
    const archiveJson = JSON.parse(archiveSso.stdout);
    expect(archiveJson.root.path).toBe(ssoWorktree);
    expect(fs.existsSync(path.join(ssoWorktree, 'openspec', 'specs', 'auth', 'spec.md'))).toBe(true);
    expect(fs.existsSync(path.join(storeRoot, 'openspec', 'specs', 'auth', 'spec.md'))).toBe(false);
    expect(fs.existsSync(path.join(refundsPayload.change.path, 'proposal.md'))).toBe(true);

    // Commit and push each planning branch independently to origin (separate planning PRs!)
    git(ssoWorktree, ['add', '-A']);
    git(ssoWorktree, ['commit', '-m', 'Plan and archive SSO']);
    git(ssoWorktree, ['push', '-u', 'origin', 'openspec/add-sso']);

    git(refundsWorktree, ['add', '-A']);
    git(refundsWorktree, ['commit', '-m', 'Plan refunds']);
    git(refundsWorktree, ['push', '-u', 'origin', 'openspec/add-refunds']);

    const remoteBranches = git(storeRemote, ['branch', '--list']);
    expect(remoteBranches).toContain('openspec/add-sso');
    expect(remoteBranches).toContain('openspec/add-refunds');

    // Deleting code worktree A does NOT affect planning artifacts or worktree B
    git(codeRepo, ['worktree', 'remove', worktreeA]);
    expect(fs.existsSync(ssoWorktree)).toBe(true);
    expect(fs.existsSync(refundsWorktree)).toBe(true);
  }, 30_000);

  it('does not falsely claim inherited main-branch changes inside isolated worktrees', async () => {
    // Commit an active change directly on main in the primary store checkout
    const inheritedDir = path.join(storeRoot, 'openspec', 'changes', 'existing-work');
    fs.mkdirSync(inheritedDir, { recursive: true });
    fs.writeFileSync(path.join(inheritedDir, '.openspec.yaml'), 'schema: spec-driven\n');
    fs.writeFileSync(path.join(inheritedDir, 'proposal.md'), '# Existing work\n');
    git(storeRoot, ['add', '-A']);
    git(storeRoot, ['commit', '-m', 'Add existing-work on main']);

    // Create a new isolated change (which branches off main and therefore has existing-work on disk too)
    const createRes = await runCLI(['new', 'change', 'add-sso', '--json'], {
      cwd: worktreeA,
      env,
    });
    expect(createRes.exitCode).toBe(0);

    // existing-work MUST resolve cleanly to primary storeRoot (not ambiguous, not hijacked by add-sso worktree!)
    const statusExisting = await runCLI(['status', '--change', 'existing-work', '--json'], {
      cwd: worktreeB,
      env,
    });
    expect(statusExisting.exitCode).toBe(0);
    const existingJson = JSON.parse(statusExisting.stdout);
    expect(existingJson.root.path).toBe(storeRoot);
    expect(existingJson.root.isolated).toBeUndefined();

    // List reports both without ambiguity
    const listRes = await runCLI(['list', '--json'], { cwd: codeRepo, env });
    expect(listRes.exitCode).toBe(0);
    const changes = JSON.parse(listRes.stdout).changes;
    const existingEntry = changes.find((c: any) => c.name === 'existing-work');
    const ssoEntry = changes.find((c: any) => c.name === 'add-sso');
    expect(existingEntry.isolated).toBeUndefined();
    expect(existingEntry.ambiguous).toBeUndefined();
    expect(ssoEntry.isolated).toBe(true);
  }, 20_000);

  it('fails closed on ambiguous divergent copies of the same change across checkouts', async () => {
    const createRes = await runCLI(['new', 'change', 'add-sso', '--json'], {
      cwd: worktreeA,
      env,
    });
    expect(createRes.exitCode).toBe(0);
    const ssoWorktree = JSON.parse(createRes.stdout).root.path;

    // Commit add-sso in worktree, then diverge in BOTH primary and worktree
    fs.writeFileSync(path.join(ssoWorktree, 'openspec', 'changes', 'add-sso', 'proposal.md'), '# Version A\n');
    git(ssoWorktree, ['add', '-A']);
    git(ssoWorktree, ['commit', '-m', 'Initial SSO']);

    // Merge into main so both checkouts have it, then make conflicting uncommitted edits in both
    git(storeRoot, ['merge', '--no-ff', 'openspec/add-sso', '-m', 'Merge SSO draft']);
    fs.writeFileSync(path.join(storeRoot, 'openspec', 'changes', 'add-sso', 'proposal.md'), '# Primary Edit\n');
    fs.writeFileSync(path.join(ssoWorktree, 'openspec', 'changes', 'add-sso', 'proposal.md'), '# Worktree Edit\n');

    const statusRes = await runCLI(['status', '--change', 'add-sso', '--json'], {
      cwd: worktreeA,
      env,
    });
    expect(statusRes.exitCode).not.toBe(0);
    expect(statusRes.stdout + statusRes.stderr).toContain('divergent copies');
  }, 20_000);

  it('safely prunes only clean, merged managed worktrees and preserves dirty or unmerged ones', async () => {
    const ssoRes = await runCLI(['new', 'change', 'add-sso', '--json'], { cwd: worktreeA, env });
    expect(ssoRes.exitCode).toBe(0);
    const ssoWt = JSON.parse(ssoRes.stdout).root.path;

    const refundsRes = await runCLI(['new', 'change', 'add-refunds', '--json'], { cwd: worktreeB, env });
    expect(refundsRes.exitCode).toBe(0);
    const refundsWt = JSON.parse(refundsRes.stdout).root.path;

    // Commit add-sso and archive it, then leave it UNMERGED first
    fs.writeFileSync(path.join(ssoWt, 'openspec', 'changes', 'add-sso', 'proposal.md'), '# SSO\n');
    const archRes = await runCLI(['archive', 'add-sso', '-y', '--skip-specs', '--json'], {
      cwd: worktreeA,
      env,
    });
    expect(archRes.exitCode).toBe(0);
    git(ssoWt, ['add', '-A']);
    git(ssoWt, ['commit', '-m', 'Archive SSO']);

    // Leave add-refunds dirty (uncommitted)
    fs.writeFileSync(path.join(refundsWt, 'openspec', 'changes', 'add-refunds', 'proposal.md'), '# Dirty\n');

    // Prune BEFORE merge: BOTH must be kept (sso=unmerged, refunds=dirty)!
    const pruneBefore = await runCLI(['store', 'prune', 'team-plans', '--json'], {
      cwd: codeRepo,
      env,
    });
    expect(pruneBefore.exitCode).toBe(0);
    const beforeJson = JSON.parse(pruneBefore.stdout);
    expect(beforeJson.stores[0].removed).toEqual([]);
    expect(beforeJson.stores[0].kept).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ change: 'add-sso', reason: 'unmerged' }),
        expect.objectContaining({ change: 'add-refunds', reason: 'dirty' }),
      ])
    );
    expect(fs.existsSync(ssoWt)).toBe(true);
    expect(fs.existsSync(refundsWt)).toBe(true);

    // Refuses creating another change named add-sso while unmerged worktree exists
    const dupRes = await runCLI(['new', 'change', 'add-sso', '--json'], { cwd: worktreeA, env });
    expect(dupRes.exitCode).not.toBe(0);
    expect(JSON.parse(dupRes.stdout).status[0].code).toBe('store_worktree_exists');

    // Now merge openspec/add-sso into main
    git(storeRoot, ['merge', '--no-ff', 'openspec/add-sso', '-m', 'Merge SSO archive']);

    // Dry run shows add-sso would be removed without deleting it
    const dryRun = await runCLI(['store', 'prune', 'team-plans', '--dry-run', '--json'], {
      cwd: codeRepo,
      env,
    });
    expect(dryRun.exitCode).toBe(0);
    expect(JSON.parse(dryRun.stdout).stores[0].removed.map((r: any) => r.change)).toEqual(['add-sso']);
    expect(fs.existsSync(ssoWt)).toBe(true);

    // Actual prune removes ONLY clean+merged add-sso and its branch, keeping dirty add-refunds untouched!
    const pruneAfter = await runCLI(['store', 'prune', 'team-plans', '--json'], {
      cwd: codeRepo,
      env,
    });
    expect(pruneAfter.exitCode).toBe(0);
    const afterJson = JSON.parse(pruneAfter.stdout);
    expect(afterJson.stores[0].removed).toEqual([
      expect.objectContaining({
        change: 'add-sso',
        branch: 'openspec/add-sso',
        branchDeleted: true,
      }),
    ]);
    expect(afterJson.stores[0].kept).toEqual([
      expect.objectContaining({ change: 'add-refunds', reason: 'dirty' }),
    ]);
    expect(fs.existsSync(ssoWt)).toBe(false);
    expect(fs.existsSync(refundsWt)).toBe(true);
  }, 25_000);

  it('supports --in-place opt-out and stays in-place for non-git stores and inside-store cwd', async () => {
    // --in-place writes directly into storeRoot
    const inPlace = await runCLI(['new', 'change', 'direct-change', '--in-place', '--json'], {
      cwd: worktreeA,
      env,
    });
    expect(inPlace.exitCode).toBe(0);
    const inPlaceJson = JSON.parse(inPlace.stdout);
    expect(inPlaceJson.change.isolated).toBeUndefined();
    expect(inPlaceJson.root.path).toBe(storeRoot);
    expect(fs.existsSync(path.join(storeRoot, 'openspec', 'changes', 'direct-change'))).toBe(true);

    // Running directly inside storeRoot (source === 'nearest') also stays in-place
    const insideStore = await runCLI(['new', 'change', 'inside-change', '--json'], {
      cwd: storeRoot,
      env,
    });
    expect(insideStore.exitCode).toBe(0);
    expect(JSON.parse(insideStore.stdout).root.path).toBe(storeRoot);

    // Non-git registered store falls back gracefully to in-place
    const nonGitStore = path.join(tempDir, 'plain-store');
    createOpenSpecRoot(nonGitStore);
    await registerStore({ id: 'plain-store', localPath: nonGitStore, globalDataDir });
    const plainRes = await runCLI(['new', 'change', 'plain-change', '--store', 'plain-store', '--json'], {
      cwd: worktreeA,
      env,
    });
    expect(plainRes.exitCode).toBe(0);
    expect(JSON.parse(plainRes.stdout).root.path).toBe(nonGitStore);
  }, 20_000);

  it('auto-isolates a second concurrent change from a non-worktree repo when the store already has active work', async () => {
    // First change from main checkout (non-worktree) against a clean store stays in-place
    const first = await runCLI(['new', 'change', 'first-feature', '--json'], {
      cwd: codeRepo,
      env,
    });
    expect(first.exitCode).toBe(0);
    expect(JSON.parse(first.stdout).root.path).toBe(storeRoot);
    expect(JSON.parse(first.stdout).change.isolated).toBeUndefined();

    // Second change from main checkout while store has active/uncommitted work auto-isolates
    const second = await runCLI(['new', 'change', 'second-feature', '--json'], {
      cwd: codeRepo,
      env,
    });
    expect(second.exitCode).toBe(0);
    const secondJson = JSON.parse(second.stdout);
    expect(secondJson.change.isolated).toBe(true);
    expect(secondJson.change.branch).toBe('openspec/second-feature');
    expect(secondJson.root.path).toBe(
      path.join(storeRoot, '.openspec-store', 'worktrees', 'second-feature')
    );
  }, 20_000);

  it('prevents a nested coding-tool git worktree without openspec/ from escaping into the parent checkout', async () => {
    // Parent repo has openspec/ on main, but an older branch before openspec init does not
    const repo = path.join(tempDir, 'nested-wt-repo');
    initGitRepo(repo, { 'README.md': '# Base\n' });
    git(repo, ['branch', 'pre-openspec']);
    createOpenSpecRoot(repo);
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'Add openspec']);

    // Simulate Claude Code placing a worktree inside .claude/worktrees/legacy/
    const nestedWt = path.join(repo, '.claude', 'worktrees', 'legacy');
    fs.mkdirSync(path.dirname(nestedWt), { recursive: true });
    git(repo, ['worktree', 'add', nestedWt, 'pre-openspec']);

    // `openspec list --json` inside nestedWt must NOT silently resolve parent `repo/openspec/`!
    const listRes = await runCLI(['list', '--json'], { cwd: nestedWt, env });
    expect(listRes.exitCode).not.toBe(0);
    const parsed = JSON.parse(listRes.stdout);
    expect(parsed.root).toBeNull();
  }, 20_000);
});
