import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { getGlobalDataDir, registerStore } from '../../src/core/index.js';
import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import { snapshotDirectory as snapshot } from '../helpers/fs-snapshot.js';
import { createOpenSpecRoot, writeSpec } from '../helpers/openspec-fixtures.js';

const authSpec = (expiry: string, extra = ''): string => `## Purpose

Shared authentication behavior for every application.

## Requirements

### Requirement: Password login
The system SHALL let a user sign in with an email address and password.

#### Scenario: Valid credentials
- **WHEN** a user submits a valid email and password
- **THEN** the system creates a session

### Requirement: Session expiry
The system SHALL expire a session after ${expiry}.

#### Scenario: Idle session
- **WHEN** a session has been idle past the limit
- **THEN** the system requires the user to sign in again
${extra}`;

const SSO = `
### Requirement: Enterprise SSO login
The system SHALL let a user sign in through their organization's SAML identity provider.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
`;

const ADD_SSO = `## ADDED Requirements
${SSO}`;

const modifyExpiry = (expiry: string): string => `## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after ${expiry}.

#### Scenario: Idle session
- **WHEN** a session has been idle past the limit
- **THEN** the system requires the user to sign in again
`;

describe('proposed updates to specs another root owns', { timeout: 60_000 }, () => {
  let tempDir: string;
  let env: NodeJS.ProcessEnv;
  let appRepo: string;
  let storeRoot: string;

  const git = (cwd: string, ...args: string[]): string =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd,
      encoding: 'utf-8',
    }).trim();

  function commitSpec(root: string, content: string, message: string): string {
    writeSpec(root, 'auth', content);
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', message);
    return git(root, 'rev-parse', 'HEAD');
  }

  beforeEach(async () => {
    tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-proposed-updates-')));
    env = {
      XDG_DATA_HOME: path.join(tempDir, 'data'),
      XDG_CONFIG_HOME: path.join(tempDir, 'config'),
      OPEN_SPEC_INTERACTIVE: '0',
      OPENSPEC_TELEMETRY: '0',
    };

    storeRoot = path.join(tempDir, 'team-specs');
    createOpenSpecRoot(storeRoot);
    git(storeRoot, 'init', '-q', '-b', 'main');
    commitSpec(storeRoot, authSpec('30 days of inactivity'), 'auth spec');
    await registerStore({ id: 'team-specs', localPath: storeRoot, globalDataDir: getGlobalDataDir({ env }) });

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

  const cli = (args: string[], cwd = appRepo): Promise<RunCLIResult> => runCLI(args, { cwd, env });
  const changeDir = (name: string): string => path.join(appRepo, 'openspec', 'changes', name);
  const baseLine = (revision: string): string =>
    `<!-- Proposed update to openspec/specs/auth/spec.md in team-specs, written against revision ${revision} -->\n\n`;

  /** A change in the app repo with one spec file at `target`. `base` is the revision its first line names, or null for none. */
  async function writeChange(
    name: string,
    delta: string,
    { target = 'spec-updates/team-specs/auth', base = git(storeRoot, 'rev-parse', 'HEAD') as string | null } = {}
  ): Promise<void> {
    expect((await cli(['new', 'change', name, '--json'])).exitCode).toBe(0);
    const dir = path.join(changeDir(name), ...target.split('/'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'spec.md'), (base ? baseLine(base) : '') + delta);
    fs.writeFileSync(path.join(changeDir(name), 'tasks.md'), '## 1. Work\n- [x] 1.1 Done\n');
    fs.writeFileSync(
      path.join(changeDir(name), 'proposal.md'),
      '## Why\nExercise a proposed update to a spec that another root owns, end to end.\n\n## What Changes\n- auth\n'
    );
  }

  async function proposedUpdates(name: string): Promise<any[]> {
    const result = await cli(['status', '--change', name, '--json']);
    expect(result.exitCode).toBe(0);
    return JSON.parse(result.stdout).proposedUpdates ?? [];
  }

  const findings = (update: any): Record<string, string> =>
    Object.fromEntries(update.requirements.map((r: any) => [r.name, r.finding]));

  it('reports a proposal without writing to the change or to the owning root', async () => {
    await writeChange('add-sso', ADD_SSO);
    const store = snapshot(storeRoot);
    const change = snapshot(changeDir('add-sso'));

    const [update] = await proposedUpdates('add-sso');
    expect(update).toMatchObject({ file: 'spec-updates/team-specs/auth/spec.md', reference: 'team-specs', spec: 'auth' });
    expect(update.base).toBe(git(storeRoot, 'rev-parse', 'HEAD'));
    expect(update.comparedWith).toMatchObject({ branch: 'main', revision: update.base });
    expect(findings(update)).toEqual({ 'Enterprise SSO login': 'not_in_spec' });

    // A change that only proposes to another root needs no delta of its own.
    expect((await cli(['validate', 'add-sso'])).exitCode).toBe(0);
    const status = JSON.parse((await cli(['status', '--change', 'add-sso', '--json'])).stdout);
    expect(status.artifacts.find((artifact: any) => artifact.id === 'specs').status).toBe('done');
    const apply = await cli(['instructions', 'apply', '--change', 'add-sso', '--json']);
    expect(apply.exitCode).toBe(0);
    expect(JSON.parse(apply.stdout).instruction).not.toContain('Before implementing');
    expect(snapshot(storeRoot)).toEqual(store);
    expect(snapshot(changeDir('add-sso'))).toEqual(change);
  });

  it('says a requirement changed since the update was written, and what else changed', async () => {
    await writeChange('remember-me', modifyExpiry('30 days of inactivity, or 90 days when remembered'));
    commitSpec(storeRoot, authSpec('7 days of inactivity', SSO), 'seven days and sso');

    const [update] = await proposedUpdates('remember-me');
    expect(findings(update)).toEqual({ 'Session expiry': 'changed' });
    expect(update.alsoChangedSinceBase).toEqual(['Enterprise SSO login (added)']);

    const validate = await cli(['validate', 'remember-me']);
    expect(validate.exitCode).toBe(0);
    expect(validate.stdout + validate.stderr).toContain('"Session expiry" changed in team-specs since this file was written');

    const apply = await cli(['instructions', 'apply', '--change', 'remember-me']);
    expect(apply.stdout).toContain('Session expiry: changed in the spec since');
    const applyJson = JSON.parse((await cli(['instructions', 'apply', '--change', 'remember-me', '--json'])).stdout);
    expect(applyJson.instruction).toMatch(/^Before implementing: the auth spec changed/);
  });

  it('does not call a requirement changed when only other requirements moved', async () => {
    await writeChange('shorter', modifyExpiry('7 days of inactivity'));
    commitSpec(storeRoot, authSpec('30 days of inactivity', SSO), 'sso');

    const [update] = await proposedUpdates('shorter');
    expect(findings(update)).toEqual({ 'Session expiry': 'not_in_spec' });
    expect(update.alsoChangedSinceBase).toEqual(['Enterprise SSO login (added)']);
    const validate = await cli(['validate', 'shorter']);
    expect(validate.stdout + validate.stderr).not.toContain('WARNING');
  });

  it('reads what the checkout says and labels uncommitted edits, without calling anything accepted', async () => {
    await writeChange('shorter', modifyExpiry('7 days of inactivity'));
    writeSpec(storeRoot, 'auth', authSpec('7 days of inactivity'));

    const [update] = await proposedUpdates('shorter');
    expect(findings(update)).toEqual({ 'Session expiry': 'in_spec' });
    expect(update.comparedWith.uncommitted).toBe(true);

    const text = (await cli(['status', '--change', 'shorter'])).stdout;
    expect(text).toContain('with uncommitted changes');
    expect(text).not.toMatch(/accepted/i);
  });

  it('warns when a proposed update does not say what it was written against', async () => {
    await writeChange('shorter', modifyExpiry('7 days of inactivity'), { base: null });

    const [update] = await proposedUpdates('shorter');
    expect(update.base).toBeUndefined();
    expect(findings(update)).toEqual({ 'Session expiry': 'not_in_spec' });
    const validate = await cli(['validate', 'shorter']);
    expect(validate.exitCode).toBe(0);
    expect(validate.stdout + validate.stderr).toContain('WARNING');
  });

  it('compares nothing when the revision is not in the checkout, as after a shallow clone or a repointed reference', async () => {
    await writeChange('shorter', modifyExpiry('7 days of inactivity'), { base: 'abcdef1234567' });

    const [update] = await proposedUpdates('shorter');
    expect(update.requirements).toEqual([]);
    expect(update.unavailable).toContain('abcdef1');
    expect(update.unavailable).toContain('not the repository this update was written for');
    const validate = await cli(['validate', 'shorter']);
    expect(validate.exitCode).toBe(0);
    expect(validate.stdout + validate.stderr).toContain('Not compared');
  });

  it('does not read a same-named spec from a different repository the reference now points at', async () => {
    await writeChange('shorter', modifyExpiry('7 days of inactivity'));
    // The same folder now holds an unrelated repository that also has an auth spec.
    fs.rmSync(path.join(storeRoot, '.git'), { recursive: true, force: true });
    git(storeRoot, 'init', '-q', '-b', 'main');
    commitSpec(storeRoot, authSpec('7 days of inactivity'), 'unrelated auth spec');

    const [update] = await proposedUpdates('shorter');
    expect(update.requirements).toEqual([]);
    expect(update.unavailable).toContain('not the repository this update was written for');
  });

  it('says the spec was moved or removed instead of calling every requirement a mismatch', async () => {
    await writeChange('shorter', modifyExpiry('7 days of inactivity'));
    git(storeRoot, 'mv', 'openspec/specs/auth', 'openspec/specs/identity');
    git(storeRoot, 'commit', '-q', '-m', 'rename auth to identity');

    const [update] = await proposedUpdates('shorter');
    expect(update.requirements).toEqual([]);
    expect(update.unavailable).toContain('moved or removed');
  });

  it('applies the delta rules to a proposed update', async () => {
    await writeChange('bad', '## ADDED Requirements\n\n### Requirement: No scenario\nThe system SHALL do something.\n');
    const validate = await cli(['validate', 'bad', '--json']);
    expect(validate.exitCode).not.toBe(0);
    const issues = JSON.parse(validate.stdout).items[0].issues;
    expect(issues.some((issue: any) => issue.level === 'ERROR' && issue.path.startsWith('spec-updates/team-specs/'))).toBe(true);
  });

  it('archives finished work while the proposal is still not in the spec', async () => {
    await writeChange('add-sso', ADD_SSO);
    const store = snapshot(storeRoot);

    const archived = await cli(['archive', 'add-sso', '--yes']);
    expect(archived.exitCode).toBe(0);
    expect(archived.stdout).toContain('still proposes updates that are not in the specs they are for');
    expect(snapshot(storeRoot)).toEqual(store);

    const archiveRoot = path.join(appRepo, 'openspec', 'changes', 'archive');
    const [folder] = fs.readdirSync(archiveRoot);
    expect(fs.existsSync(path.join(archiveRoot, folder, 'spec-updates', 'team-specs', 'auth', 'spec.md'))).toBe(true);
    expect(fs.readdirSync(path.join(appRepo, 'openspec', 'specs'))).toEqual([]);

    // Archiving does not hide it: every later `list` shows it until the spec says the same.
    const listed = await cli(['list']);
    expect(listed.stdout).toContain('auth in team-specs: Enterprise SSO login');
    expect(listed.stdout).toContain(`archive/${folder}/spec-updates/team-specs/auth/spec.md`);
    expect(JSON.parse((await cli(['list', '--json'])).stdout).proposedUpdates[0]).toMatchObject({ change: folder, archived: true });

    commitSpec(storeRoot, authSpec('30 days of inactivity', SSO), 'sso');
    expect((await cli(['list'])).stdout).not.toContain('team-specs');
    expect(JSON.parse((await cli(['list', '--json'])).stdout).proposedUpdates).toBeUndefined();
  });

  it('applies local deltas at archive and leaves a same-named spec in another root alone', async () => {
    writeSpec(appRepo, 'auth', authSpec('30 days of inactivity'));
    await writeChange('both', ADD_SSO);
    const localDir = path.join(changeDir('both'), 'specs', 'auth');
    fs.mkdirSync(localDir, { recursive: true });
    fs.writeFileSync(path.join(localDir, 'spec.md'), modifyExpiry('1 day of inactivity'));
    const store = snapshot(storeRoot);

    expect((await cli(['archive', 'both', '--yes'])).exitCode).toBe(0);
    const local = fs.readFileSync(path.join(appRepo, 'openspec', 'specs', 'auth', 'spec.md'), 'utf-8');
    expect(local).toContain('1 day of inactivity');
    expect(local).not.toContain('Enterprise SSO login');
    expect(snapshot(storeRoot)).toEqual(store);
  });

  describe('in the root that owns the spec', () => {
    const adopted = (): string => path.join(storeRoot, 'openspec', 'changes', 'remember-me', 'specs', 'auth', 'spec.md');
    const ownerSpec = (): string => fs.readFileSync(path.join(storeRoot, 'openspec', 'specs', 'auth', 'spec.md'), 'utf-8');

    /** The owner takes up a proposal written against `base` as a change of their own. */
    async function adopt(base: string): Promise<void> {
      expect((await cli(['new', 'change', 'remember-me', '--json'], storeRoot)).exitCode).toBe(0);
      const dir = path.join(storeRoot, 'openspec', 'changes', 'remember-me');
      fs.mkdirSync(path.dirname(adopted()), { recursive: true });
      fs.writeFileSync(adopted(), baseLine(base) + modifyExpiry('30 days of inactivity, or 90 days when remembered'));
      fs.writeFileSync(path.join(dir, 'tasks.md'), '## 1. Work\n- [x] 1.1 Done\n');
      fs.writeFileSync(
        path.join(dir, 'proposal.md'),
        '## Why\nTaken up from the web-app change of the same name, to exercise the owner side.\n\n## What Changes\n- auth\n'
      );
    }

    it('reports what changed since the proposal was written', async () => {
      const base = git(storeRoot, 'rev-parse', 'HEAD');
      commitSpec(storeRoot, authSpec('7 days of inactivity'), 'seven days');
      await adopt(base);

      const status = JSON.parse((await cli(['status', '--change', 'remember-me', '--json'], storeRoot)).stdout);
      expect(status.proposedUpdates).toHaveLength(1);
      expect(status.proposedUpdates[0]).toMatchObject({ reference: '', spec: 'auth', base });
      expect(findings(status.proposedUpdates[0])).toEqual({ 'Session expiry': 'changed' });
    });

    it('refuses to archive over a requirement that changed, until the delta is reviewed against the current spec', async () => {
      const base = git(storeRoot, 'rev-parse', 'HEAD');
      const current = commitSpec(storeRoot, authSpec('7 days of inactivity'), 'seven days');
      await adopt(base);
      const before = ownerSpec();

      const refused = await cli(['archive', 'remember-me', '--yes'], storeRoot);
      expect(refused.exitCode).not.toBe(0);
      expect(refused.stdout + refused.stderr).toContain('Session expiry: changed in the spec since');
      expect(ownerSpec()).toBe(before);
      expect(fs.existsSync(adopted())).toBe(true);

      fs.writeFileSync(adopted(), baseLine(current) + modifyExpiry('7 days of inactivity, or 90 days when remembered'));
      expect((await cli(['archive', 'remember-me', '--yes'], storeRoot)).exitCode).toBe(0);
      expect(ownerSpec()).toContain('7 days of inactivity, or 90 days when remembered');
    });

    it('archives without a stop when the spec changed only in requirements the delta does not touch', async () => {
      const base = git(storeRoot, 'rev-parse', 'HEAD');
      commitSpec(storeRoot, authSpec('30 days of inactivity', SSO), 'sso');
      await adopt(base);

      expect((await cli(['archive', 'remember-me', '--yes'], storeRoot)).exitCode).toBe(0);
      expect(ownerSpec()).toContain('90 days when remembered');
      expect(ownerSpec()).toContain('Enterprise SSO login');
    });

    it('refuses to archive a delta whose revision this repository does not have', async () => {
      await adopt('abcdef1234567');
      const before = ownerSpec();

      const refused = await cli(['archive', 'remember-me', '--yes'], storeRoot);
      expect(refused.exitCode).not.toBe(0);
      expect(refused.stdout + refused.stderr).toContain('abcdef1');
      expect(ownerSpec()).toBe(before);
    });
  });

  it('reports nothing for a local delta that names no base revision', async () => {
    writeSpec(appRepo, 'auth', authSpec('30 days of inactivity'));
    await writeChange('local', modifyExpiry('7 days of inactivity'), { target: 'specs/auth', base: null });
    expect(await proposedUpdates('local')).toEqual([]);
  });

  it('rejects a proposed update for a root the project does not reference', async () => {
    await writeChange('add-sso', ADD_SSO, { target: 'spec-updates/billing-specs/auth', base: null });
    const validate = await cli(['validate', 'add-sso', '--json']);
    expect(validate.exitCode).not.toBe(0);
    expect(validate.stdout).toContain('billing-specs');
  });

  it('warns instead of failing when the referenced root is not on this machine', async () => {
    await writeChange('add-sso', ADD_SSO);
    fs.rmSync(storeRoot, { recursive: true, force: true });

    const [update] = await proposedUpdates('add-sso');
    expect(update.unavailable).toBeTruthy();
    const validate = await cli(['validate', 'add-sso']);
    expect(validate.exitCode).toBe(0);
    expect(validate.stdout + validate.stderr).toContain('Not checked against');
  });

  it('resolves a reference declared by path, with no registry or store metadata', async () => {
    const platform = path.join(appRepo, 'packages', 'platform');
    createOpenSpecRoot(platform);
    writeSpec(platform, 'auth', authSpec('30 days of inactivity'));
    git(appRepo, 'init', '-q', '-b', 'main');
    git(appRepo, 'add', '-A');
    git(appRepo, 'commit', '-q', '-m', 'init');
    fs.writeFileSync(
      path.join(appRepo, 'openspec', 'config.yaml'),
      'schema: spec-driven\nreferences:\n  - id: platform\n    path: packages/platform\n'
    );
    const head = git(appRepo, 'rev-parse', 'HEAD');
    expect((await cli(['new', 'change', 'add-sso', '--json'])).exitCode).toBe(0);
    const dir = path.join(changeDir('add-sso'), 'spec-updates', 'platform', 'auth');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'spec.md'),
      `<!-- Proposed update to openspec/specs/auth/spec.md in platform, written against revision ${head} -->\n\n${ADD_SSO}`
    );

    const [update] = await proposedUpdates('add-sso');
    expect(update).toMatchObject({ reference: 'platform', spec: 'auth', base: head });
    expect(findings(update)).toEqual({ 'Enterprise SSO login': 'not_in_spec' });

    const instructions = await cli(['instructions', 'specs', '--change', 'add-sso']);
    expect(instructions.stdout).toContain('spec-updates/platform/<spec-id>/spec.md');
    // The read command and the first line name the same revision.
    expect(instructions.stdout).toContain(`show ${head}:./openspec/specs/<spec-id>/spec.md`);
    expect(instructions.stdout).toContain(`written against revision ${head}`);

    // Whoever implements is handed the proposed update as spec context.
    const apply = JSON.parse((await cli(['instructions', 'apply', '--change', 'add-sso', '--json'])).stdout);
    expect(apply.contextFiles.specs).toEqual([path.join(dir, 'spec.md')]);
    expect(JSON.stringify(apply.warnings ?? [])).not.toContain('no delta specs');
  });
});
