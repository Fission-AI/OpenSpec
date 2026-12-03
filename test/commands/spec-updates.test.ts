import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { getGlobalDataDir, registerStore } from '../../src/core/index.js';
import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import { snapshotDirectory as snapshot } from '../helpers/fs-snapshot.js';
import { createOpenSpecRoot, writeSpec } from '../helpers/openspec-fixtures.js';

const AUTH_SPEC = `## Purpose

Shared authentication behavior for every application.

## Requirements

### Requirement: Password login
The system SHALL let a user sign in with an email address and password.

#### Scenario: Valid credentials
- **WHEN** a user submits a valid email and password
- **THEN** the system creates a session

### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 30 days
- **THEN** the system requires the user to sign in again
`;

const ADD_SSO = `## ADDED Requirements

### Requirement: Enterprise SSO login
The system SHALL let a user sign in through their organization's SAML identity provider.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
`;

const expiry = (rule: string, extraScenario = ''): string => `## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after ${rule}.

#### Scenario: Idle session
- **WHEN** a session has been idle past the limit
- **THEN** the system requires the user to sign in again
${extraScenario}`;

describe('proposed spec updates across roots', { timeout: 60_000 }, () => {
  let tempDir: string;
  let env: NodeJS.ProcessEnv;
  let appRepo: string;
  let storeRoot: string;
  let ownerClone: string;

  beforeEach(async () => {
    tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-spec-updates-')));
    env = {
      XDG_DATA_HOME: path.join(tempDir, 'data'),
      XDG_CONFIG_HOME: path.join(tempDir, 'config'),
      OPEN_SPEC_INTERACTIVE: '0',
      OPENSPEC_TELEMETRY: '0',
    };

    storeRoot = path.join(tempDir, 'team-specs');
    createOpenSpecRoot(storeRoot);
    writeSpec(storeRoot, 'auth', AUTH_SPEC);
    await registerStore({ id: 'team-specs', localPath: storeRoot, globalDataDir: getGlobalDataDir({ env }) });

    // A second checkout of the same store: where a spec owner prepares the update.
    ownerClone = path.join(tempDir, 'owner-clone');
    fs.cpSync(storeRoot, ownerClone, { recursive: true });

    appRepo = path.join(tempDir, 'web-app');
    createOpenSpecRoot(appRepo);
    fs.writeFileSync(
      path.join(appRepo, 'openspec', 'config.yaml'),
      'schema: spec-driven\nreferences:\n  - team-specs\n'
    );
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const cli = (args: string[], cwd: string): Promise<RunCLIResult> => runCLI(args, { cwd, env });
  const changeDir = (name: string, root = appRepo): string => path.join(root, 'openspec', 'changes', name);
  const authSpec = (root: string): string =>
    fs.readFileSync(path.join(root, 'openspec', 'specs', 'auth', 'spec.md'), 'utf-8');

  async function writeChange(name: string, deltaId: string, delta: string, root = appRepo): Promise<void> {
    expect((await cli(['new', 'change', name, '--json'], root)).exitCode).toBe(0);
    const dir = path.join(changeDir(name, root), 'specs', ...deltaId.split('/'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'spec.md'), delta);
    fs.writeFileSync(path.join(changeDir(name, root), 'tasks.md'), '## 1. Work\n- [x] 1.1 Done\n');
    fs.writeFileSync(
      path.join(changeDir(name, root), 'proposal.md'),
      '## Why\nExercise a proposed update to a spec that another root owns, end to end.\n\n## What Changes\n- auth\n'
    );
  }

  async function specUpdates(name: string, root = appRepo): Promise<any[]> {
    const result = await cli(['status', '--change', name, '--json'], root);
    expect(result.exitCode).toBe(0);
    return JSON.parse(result.stdout).specUpdates ?? [];
  }

  it('keeps an accepted update accepted after a later change moves the requirement on', async () => {
    const git = (...args: string[]): void => {
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: storeRoot });
    };
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'auth spec');

    await writeChange('shorten-expiry', '@team-specs/auth', expiry('7 days of inactivity'));
    await specUpdates('shorten-expiry');
    expect((await cli(['sync', changeDir('shorten-expiry')], storeRoot)).exitCode).toBe(0);
    git('commit', '-qam', 'accept 7 days');
    expect((await specUpdates('shorten-expiry'))[0].state).toBe('accepted');

    // A later change rewrites the same requirement. The first one was still accepted.
    const specFile = path.join(storeRoot, 'openspec', 'specs', 'auth', 'spec.md');
    fs.writeFileSync(specFile, authSpec(storeRoot).replace('after 7 days', 'after 14 days'));
    git('commit', '-qam', 'accept 14 days');

    const [update] = await specUpdates('shorten-expiry');
    expect(update.state).toBe('accepted');
    expect(update.requirements[0].detail).toContain('has changed it again since');
    expect((await cli(['archive', 'shorten-expiry', '--yes'], appRepo)).exitCode).toBe(0);
  });

  it('plans beside the code without touching the store, and reads acceptance off the owning spec', async () => {
    const before = snapshot(storeRoot);
    await writeChange('add-sso', '@team-specs/auth', ADD_SSO);

    const [pending] = await specUpdates('add-sso');
    expect(pending).toMatchObject({
      delta: '@team-specs/auth',
      spec: 'auth',
      owner: 'team-specs',
      state: 'pending',
      requirements: [{ name: 'Enterprise SSO login', operation: 'added', state: 'pending' }],
    });
    expect((await cli(['validate', 'add-sso'], appRepo)).exitCode).toBe(0);
    expect(snapshot(storeRoot)).toEqual(before);
    // The delta is never applied to a same-named spec in the change's own root.
    expect(fs.existsSync(path.join(appRepo, 'openspec', 'specs', 'auth'))).toBe(false);

    // The owner pulls the update into the checkout they are standing in.
    const sync = await cli(['sync', changeDir('add-sso'), '--json'], ownerClone);
    expect(sync.exitCode).toBe(0);
    expect(JSON.parse(sync.stdout).synced).toMatchObject([{ spec: 'auth', added: 1 }]);
    expect(authSpec(ownerClone)).toContain('### Requirement: Enterprise SSO login');
    expect(snapshot(storeRoot)).toEqual(before);

    // "Accepted" is nothing stored: it is what the registered checkout says once it has the update.
    fs.cpSync(ownerClone, storeRoot, { recursive: true });
    expect((await specUpdates('add-sso'))[0].state).toBe('accepted');
    const again = await cli(['sync', changeDir('add-sso'), '--json'], ownerClone);
    expect(JSON.parse(again.stdout)).toMatchObject({ synced: [], alreadyAccepted: 1 });
  });

  it('keeps an earlier accepted update when two changes touch different requirements', async () => {
    await writeChange('add-sso', '@team-specs/auth', ADD_SSO);
    await writeChange('shorter-sessions', '@team-specs/auth', expiry('7 days of inactivity'));
    await specUpdates('shorter-sessions');

    expect((await cli(['sync', changeDir('add-sso')], ownerClone)).exitCode).toBe(0);
    fs.cpSync(ownerClone, storeRoot, { recursive: true });

    // The other change's requirement did not move, so it is still simply pending.
    expect((await specUpdates('shorter-sessions'))[0].state).toBe('pending');
    expect((await cli(['sync', changeDir('shorter-sessions')], ownerClone)).exitCode).toBe(0);
    expect(authSpec(ownerClone)).toContain('### Requirement: Enterprise SSO login');
    expect(authSpec(ownerClone)).toContain('after 7 days of inactivity');
  });

  it('refuses to overwrite a requirement that changed after the change was planned', async () => {
    await writeChange('shorter-sessions', '@team-specs/auth', expiry('7 days of inactivity'));
    await writeChange(
      'remember-me',
      '@team-specs/auth',
      expiry('30 days of inactivity, or 90 days when remembered')
    );
    // Both record their planning base while the spec still says 30 days.
    await specUpdates('shorter-sessions');
    await specUpdates('remember-me');
    const base = fs.readFileSync(path.join(changeDir('remember-me'), '.openspec-base.yaml'), 'utf-8');
    expect(base).toContain('after 30 days of inactivity');

    expect((await cli(['sync', changeDir('shorter-sessions')], ownerClone)).exitCode).toBe(0);
    fs.cpSync(ownerClone, storeRoot, { recursive: true });

    const [stale] = await specUpdates('remember-me');
    expect(stale.state).toBe('stale');
    expect(stale.requirements).toMatchObject([{ name: 'Session expiry', state: 'stale' }]);
    const validate = await cli(['validate', 'remember-me'], appRepo);
    expect(validate.exitCode).toBe(0);
    expect(validate.stdout + validate.stderr).toContain('openspec rebase remember-me');

    const accepted = authSpec(ownerClone);
    const refused = await cli(['sync', changeDir('remember-me')], ownerClone);
    expect(refused.exitCode).toBe(1);
    expect(refused.stdout).toContain('Nothing was written');
    expect(authSpec(ownerClone)).toBe(accepted);

    // Reconciled deliberately: the delta now keeps the accepted 7 days.
    fs.writeFileSync(
      path.join(changeDir('remember-me'), 'specs', '@team-specs', 'auth', 'spec.md'),
      expiry('7 days of inactivity, or 90 days when remembered')
    );
    expect((await cli(['rebase', 'remember-me'], appRepo)).exitCode).toBe(0);
    expect((await specUpdates('remember-me'))[0].state).toBe('pending');
    expect((await cli(['sync', changeDir('remember-me')], ownerClone)).exitCode).toBe(0);
    expect(authSpec(ownerClone)).toContain('after 7 days of inactivity, or 90 days when remembered');
  });

  it('aims each delta at the root its path names when both roots have the same capability', async () => {
    writeSpec(
      appRepo,
      'auth',
      '## Purpose\n\nHow web-app presents sign-in to its own users.\n\n## Requirements\n\n' +
        '### Requirement: Sign-in page\nThe web app SHALL show a sign-in page.\n\n' +
        '#### Scenario: Open\n- **WHEN** a signed-out user opens the app\n- **THEN** the sign-in page is shown\n'
    );
    await writeChange('add-sso', '@team-specs/auth', ADD_SSO);
    const localDir = path.join(changeDir('add-sso'), 'specs', 'auth');
    fs.mkdirSync(localDir, { recursive: true });
    fs.writeFileSync(
      path.join(localDir, 'spec.md'),
      '## ADDED Requirements\n\n### Requirement: SSO button\nThe web app SHALL show an SSO button.\n\n' +
        '#### Scenario: Visible\n- **WHEN** a signed-out user opens the app\n- **THEN** the SSO button is shown\n'
    );

    const updates = await specUpdates('add-sso');
    expect(updates.map((update) => [update.delta, update.owner])).toEqual([
      ['@team-specs/auth', 'team-specs'],
      ['auth', null],
    ]);

    // Archive waits for the owner, and never applies the store's delta locally.
    const waiting = await cli(['archive', 'add-sso', '--yes'], appRepo);
    expect(waiting.exitCode).toBe(1);
    expect(waiting.stdout + waiting.stderr).toContain('team-specs has not taken yet');

    expect((await cli(['sync', changeDir('add-sso')], ownerClone)).exitCode).toBe(0);
    expect(authSpec(ownerClone)).toContain('Enterprise SSO login');
    expect(authSpec(ownerClone)).not.toContain('SSO button');
    fs.cpSync(ownerClone, storeRoot, { recursive: true });

    expect((await cli(['archive', 'add-sso', '--yes'], appRepo)).exitCode).toBe(0);
    expect(authSpec(appRepo)).toContain('SSO button');
    expect(authSpec(appRepo)).not.toContain('Enterprise SSO login');
    expect(fs.existsSync(path.join(appRepo, 'openspec', 'specs', '@team-specs'))).toBe(false);
  });

  it('lets an abandoned change be archived without its proposed updates', async () => {
    const before = snapshot(storeRoot);
    await writeChange('add-sso', '@team-specs/auth', ADD_SSO);
    const archived = await cli(['archive', 'add-sso', '--yes', '--skip-specs'], appRepo);
    expect(archived.exitCode).toBe(0);
    expect(snapshot(storeRoot)).toEqual(before);
  });

  it('rejects a delta aimed at a root the project does not reference', async () => {
    await writeChange('add-sso', '@billing-specs/auth', ADD_SSO);
    const validate = await cli(['validate', 'add-sso', '--json'], appRepo);
    expect(validate.exitCode).toBe(1);
    expect(validate.stdout).toContain('not listed under references');
    expect((await specUpdates('add-sso'))[0]).toMatchObject({ owner: 'billing-specs', state: 'unavailable' });
  });

  it('warns instead of failing when the referenced store is not on this machine', async () => {
    await writeChange('add-sso', '@team-specs/auth', ADD_SSO);
    const elsewhere = { ...env, XDG_DATA_HOME: path.join(tempDir, 'no-stores') };
    const validate = await runCLI(['validate', 'add-sso'], { cwd: appRepo, env: elsewhere });
    expect(validate.exitCode).toBe(0);
    expect(validate.stdout + validate.stderr).toContain('Not checked against team-specs');
  });

  it('only takes a change from elsewhere into a root that the change names', async () => {
    await writeChange('add-sso', '@team-specs/auth', ADD_SSO);
    const otherStore = path.join(tempDir, 'billing-specs');
    createOpenSpecRoot(otherStore);
    await registerStore({ id: 'billing-specs', localPath: otherStore, globalDataDir: getGlobalDataDir({ env }) });
    const before = snapshot(otherStore);

    const wrongRoot = await cli(['sync', changeDir('add-sso')], otherStore);
    expect(wrongRoot.exitCode).toBe(1);
    expect(wrongRoot.stderr).toContain('proposes no updates to billing-specs');
    expect(snapshot(otherStore)).toEqual(before);

    // A root with no store id cannot be named by a change that lives elsewhere.
    const plainRoot = path.join(tempDir, 'plain');
    createOpenSpecRoot(plainRoot);
    const unnamed = await cli(['sync', changeDir('add-sso')], plainRoot);
    expect(unnamed.exitCode).toBe(1);
    expect(unnamed.stderr).toContain('has no store id');
  });

  it('applies the same guard to a change and specs that share one root', async () => {
    await writeChange('shorter-sessions', 'auth', expiry('7 days of inactivity'), storeRoot);
    await writeChange('remember-me', 'auth', expiry('30 days of inactivity, or 90 days when remembered'), storeRoot);
    await specUpdates('shorter-sessions', storeRoot);
    await specUpdates('remember-me', storeRoot);

    expect((await cli(['sync', 'shorter-sessions'], storeRoot)).exitCode).toBe(0);
    expect((await specUpdates('shorter-sessions', storeRoot))[0].state).toBe('accepted');
    expect((await specUpdates('remember-me', storeRoot))[0].state).toBe('stale');

    const accepted = authSpec(storeRoot);
    const archive = await cli(['archive', 'remember-me', '--yes'], storeRoot);
    expect(archive.exitCode).toBe(1);
    expect(archive.stdout + archive.stderr).toContain('openspec rebase remember-me');
    expect(authSpec(storeRoot)).toBe(accepted);
  });
});
