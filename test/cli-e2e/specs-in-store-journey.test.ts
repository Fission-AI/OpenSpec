import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'child_process';
import { existsSync, promises as fs, realpathSync } from 'fs';
import path from 'path';
import { tmpdir } from 'os';
import { promisify } from 'util';
import { runCLI } from '../helpers/run-cli.js';
import { cleanupTempPath } from '../helpers/temp-cleanup.js';

const execFileAsync = promisify(execFile);

/**
 * A project sets `specs.store`: it reads its main specs from a store and keeps
 * its changes in its own checkout. Two detached worktrees of the project plan concurrently, finish,
 * and their spec updates are published from a worktree of the store.
 *
 * Every step asserts on files and Git state, not on what a command prints.
 */

const STORE_ID = 'team-specs';
const TIMEOUT_MS = 90_000;

let base: string;
let store: string;
let storeReview: string;
let project: string;
let workA: string;
let workB: string;
let env: NodeJS.ProcessEnv;

const AUTH_SPEC = `# auth Specification

## Purpose
Signing in to the service with credentials the user already holds.

## Requirements
### Requirement: Password login
The system SHALL let a user sign in with an email and password.

#### Scenario: Good password
- **WHEN** the password matches
- **THEN** a session is issued
`;

const PAYMENTS_SPEC = `# payments Specification

## Purpose
Taking money from customers for the orders they have placed with us.

## Requirements
### Requirement: Capture a charge
The system SHALL capture an authorized charge.

#### Scenario: Authorized charge
- **WHEN** a charge is authorized
- **THEN** it can be captured
`;

function added(name: string, body: string): string {
  return `## ADDED Requirements
### Requirement: ${name}
${body}

#### Scenario: Happy path
- **WHEN** it is used
- **THEN** it works
`;
}

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, env: { ...process.env, ...env } });
  return stdout.trim();
}

async function write(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

async function cli(cwd: string, args: string[]) {
  return runCLI(args, { cwd, env });
}

async function json(cwd: string, args: string[]) {
  const result = await cli(cwd, [...args, '--json']);
  return { result, body: JSON.parse(result.stdout) };
}

/** Branch, HEAD and working-tree status: enough to prove a checkout was not touched. */
async function gitState(cwd: string): Promise<string> {
  return [
    await git(cwd, ['rev-parse', 'HEAD']),
    await git(cwd, ['status', '--porcelain', '--untracked-files=all']),
    await git(cwd, ['for-each-ref', '--format=%(refname) %(objectname)']),
  ].join('\n--\n');
}

async function draftChange(cwd: string, name: string, capability: string, requirement: string) {
  const created = await cli(cwd, ['new', 'change', name]);
  expect(created.exitCode, created.stderr).toBe(0);
  const dir = path.join(cwd, 'openspec', 'changes', name);
  await write(path.join(dir, 'proposal.md'), `## Why\nNeeded.\n\n## What Changes\n- Add ${requirement}.\n`);
  await write(path.join(dir, 'tasks.md'), '## 1. Build\n\n- [x] 1.1 Build it\n');
  await write(
    path.join(dir, 'specs', capability, 'spec.md'),
    added(requirement, `The system SHALL support ${requirement.toLowerCase()}.`)
  );
  return dir;
}

describe('a project that keeps its specs in a store', () => {
  beforeAll(async () => {
    base = realpathSync.native(await fs.mkdtemp(path.join(tmpdir(), 'openspec-specs-in-store-')));
    const emptyGitConfig = path.join(base, 'gitconfig');
    await fs.writeFile(emptyGitConfig, '');
    env = {
      XDG_CONFIG_HOME: path.join(base, 'xdg', 'config'),
      XDG_DATA_HOME: path.join(base, 'xdg', 'data'),
      XDG_STATE_HOME: path.join(base, 'xdg', 'state'),
      XDG_CACHE_HOME: path.join(base, 'xdg', 'cache'),
      OPENSPEC_TELEMETRY: '0',
      GIT_CONFIG_GLOBAL: emptyGitConfig,
      GIT_CONFIG_SYSTEM: emptyGitConfig,
      GIT_AUTHOR_NAME: 'Journey Tester',
      GIT_AUTHOR_EMAIL: 'journey@example.com',
      GIT_COMMITTER_NAME: 'Journey Tester',
      GIT_COMMITTER_EMAIL: 'journey@example.com',
    };

    store = path.join(base, 'specs');
    await write(path.join(store, 'openspec', 'config.yaml'), 'schema: spec-driven\n');
    await write(path.join(store, 'openspec', 'specs', 'auth', 'spec.md'), AUTH_SPEC);
    await write(path.join(store, 'openspec', 'specs', 'payments', 'spec.md'), PAYMENTS_SPEC);
    await write(path.join(store, 'openspec', 'changes', 'archive', '.gitkeep'), '');
    await git(store, ['init', '-q', '-b', 'main']);
    const registered = await cli(store, ['store', 'register', '.', '--id', STORE_ID, '--yes']);
    expect(registered.exitCode, registered.stderr).toBe(0);
    await git(store, ['add', '-A']);
    await git(store, ['commit', '-qm', 'specs']);

    // The one-time connection: one line in the project's config.
    project = path.join(base, 'shop');
    await fs.mkdir(project, { recursive: true });
    await git(project, ['init', '-q', '-b', 'main']);
    const init = await cli(project, ['init', '--tools', 'none']);
    expect(init.exitCode, init.stderr).toBe(0);
    await fs.appendFile(path.join(project, 'openspec', 'config.yaml'), `\nspecs:\n  store: ${STORE_ID}\n`);
    await git(project, ['add', '-A']);
    await git(project, ['commit', '-qm', 'project']);

    // What coding tools hand each session: a detached worktree.
    workA = path.join(base, 'wt', 'a', 'shop');
    workB = path.join(base, 'wt', 'b', 'shop');
    await git(project, ['worktree', 'add', '-q', '--detach', workA]);
    await git(project, ['worktree', 'add', '-q', '--detach', workB]);
    storeReview = path.join(base, 'wt', 'review', 'specs');
    await git(store, ['worktree', 'add', '-q', '--detach', storeReview]);
  }, TIMEOUT_MS);

  afterAll(async () => {
    await cleanupTempPath(base);
  });

  it(
    'plans concurrently, finishes locally, and publishes spec updates without touching the shared checkout',
    async () => {
      const storeBefore = await gitState(store);
      const projectBefore = await gitState(project);

      // 1. Both sessions see the shared specs and plan in their own checkout.
      const listed = await json(workA, ['list', '--specs']);
      expect(listed.body.root.path).toBe(workA);
      expect(listed.body.root.specs).toEqual({
        store_id: STORE_ID,
        path: path.join(store, 'openspec', 'specs'),
      });
      expect(listed.body.specs.map((spec: { id: string }) => spec.id).sort()).toEqual(['auth', 'payments']);

      const ssoDir = await draftChange(workA, 'add-sso', 'auth', 'Single sign-on');
      const refundsDir = await draftChange(workB, 'add-refunds', 'payments', 'Refunds');
      expect(ssoDir.startsWith(workA)).toBe(true);
      expect(refundsDir.startsWith(workB)).toBe(true);
      expect(existsSync(path.join(workA, 'openspec', 'changes', 'add-refunds'))).toBe(false);
      expect(existsSync(path.join(workB, 'openspec', 'changes', 'add-sso'))).toBe(false);
      expect(existsSync(path.join(store, 'openspec', 'changes', 'add-sso'))).toBe(false);

      for (const [cwd, name] of [
        [workA, 'add-sso'],
        [workB, 'add-refunds'],
      ] as const) {
        const validated = await cli(cwd, ['validate', name, '--strict']);
        expect(validated.exitCode, validated.stdout + validated.stderr).toBe(0);
      }
      expect(await gitState(store)).toBe(storeBefore);
      expect(await gitState(project)).toBe(projectBefore);

      // 2. Finishing a change archives it where it lives and leaves the store alone.
      const archived = await json(workA, ['archive', 'add-sso', '--yes']);
      expect(archived.result.exitCode, archived.result.stderr).toBe(0);
      expect(archived.body.archive.specsUpdated).toBe(false);
      expect(archived.body.archive.specsPending.store_id).toBe(STORE_ID);
      expect(archived.body.archive.specsPending.specs).toEqual(['auth']);
      expect(archived.body.archive.specsPending.publish).toContain(`--from ${workA}`);
      expect(existsSync(path.join(workA, 'openspec', 'changes', 'add-sso'))).toBe(false);
      expect(existsSync(path.join(workA, 'openspec', 'specs', 'auth', 'spec.md'))).toBe(false);
      expect(await gitState(store)).toBe(storeBefore);

      // 3. A checkout of the store sees both updates waiting, finished or not.
      const waiting = await json(storeReview, ['list']);
      const incoming = waiting.body.incoming as Array<{ name: string; state: string; from: string; publish: string }>;
      expect(incoming.map((entry) => [entry.name, entry.state, entry.from]).sort()).toEqual([
        ['add-refunds', 'active', workB],
        ['add-sso', 'archived', workA],
      ]);

      // 4. Publishing applies the update in that checkout and only reads the source.
      const workABefore = await gitState(workA);
      const published = await json(storeReview, ['archive', 'add-sso', '--from', workA, '--yes']);
      expect(published.result.exitCode, published.result.stdout + published.result.stderr).toBe(0);
      const refundsPublished = await json(storeReview, ['archive', 'add-refunds', '--from', workB, '--yes']);
      expect(refundsPublished.result.exitCode, refundsPublished.result.stdout + refundsPublished.result.stderr).toBe(0);

      const auth = await fs.readFile(path.join(storeReview, 'openspec', 'specs', 'auth', 'spec.md'), 'utf8');
      const payments = await fs.readFile(path.join(storeReview, 'openspec', 'specs', 'payments', 'spec.md'), 'utf8');
      expect(auth).toContain('### Requirement: Password login');
      expect(auth).toContain('### Requirement: Single sign-on');
      expect(payments).toContain('### Requirement: Capture a charge');
      expect(payments).toContain('### Requirement: Refunds');

      const recorded = (await fs.readdir(path.join(storeReview, 'openspec', 'changes', 'archive')))
        .filter((entry) => !entry.startsWith('.'))
        .map((entry) => entry.slice(11))
        .sort();
      expect(recorded).toEqual(['add-refunds', 'add-sso']);
      expect(await gitState(workA)).toBe(workABefore);
      expect(await gitState(store)).toBe(storeBefore);

      const specsValid = await cli(storeReview, ['validate', '--specs', '--strict']);
      expect(specsValid.exitCode, specsValid.stdout + specsValid.stderr).toBe(0);

      // 5. Nothing waits any more, and publishing again changes nothing.
      const after = await json(storeReview, ['list']);
      expect(after.body.incoming).toBeUndefined();
      const reviewState = await gitState(storeReview);
      const again = await cli(storeReview, ['archive', 'add-sso', '--from', workA, '--yes']);
      expect(again.exitCode, again.stdout + again.stderr).toBe(0);
      expect(await gitState(storeReview)).toBe(reviewState);
    },
    TIMEOUT_MS
  );

  it(
    'refuses to publish over a requirement that changed after the change was planned',
    async () => {
      const dir = path.join(workB, 'openspec', 'changes', 'tighten-login');
      const created = await cli(workB, ['new', 'change', 'tighten-login']);
      expect(created.exitCode, created.stderr).toBe(0);
      expect(await fs.readFile(path.join(dir, '.openspec.yaml'), 'utf8')).toContain(
        `specs_revision: ${await git(store, ['rev-parse', 'HEAD'])}`
      );
      await write(path.join(dir, 'proposal.md'), '## Why\nNeeded.\n\n## What Changes\n- Lock accounts.\n');
      await write(path.join(dir, 'tasks.md'), '- [x] 1.1 Build it\n');
      await write(
        path.join(dir, 'specs', 'auth', 'spec.md'),
        `## MODIFIED Requirements
### Requirement: Password login
The system SHALL let a user sign in with an email and password, and SHALL lock the account after five failures.

#### Scenario: Good password
- **WHEN** the password matches
- **THEN** a session is issued
`
      );

      // Meanwhile someone else lands a different edit to the same requirement.
      const specFile = path.join(store, 'openspec', 'specs', 'auth', 'spec.md');
      await fs.writeFile(
        specFile,
        (await fs.readFile(specFile, 'utf8')).replace('an email and password.', 'an email, a password and a one-time code.')
      );
      await git(store, ['commit', '-qam', 'require a one-time code']);
      const landed = await fs.readFile(specFile, 'utf8');

      const refused = await json(store, ['archive', 'tighten-login', '--from', workB, '--yes']);
      expect(refused.result.exitCode).toBe(1);
      expect(refused.body.status[0].code).toBe('archive_specs_changed_since_planned');
      expect(refused.body.status[0].message).toContain('auth: Password login');
      expect(await fs.readFile(specFile, 'utf8')).toBe(landed);
      expect(await git(store, ['status', '--porcelain'])).toBe('');
      expect(existsSync(dir)).toBe(true);
    },
    TIMEOUT_MS
  );

  it(
    'still plans in the store itself when asked to, and shows that work to the project',
    async () => {
      const created = await json(workA, ['new', 'change', 'pricing-rework', '--store', STORE_ID]);
      expect(created.result.exitCode, created.result.stderr).toBe(0);
      expect(existsSync(path.join(store, 'openspec', 'changes', 'pricing-rework'))).toBe(true);
      expect(existsSync(path.join(workA, 'openspec', 'changes', 'pricing-rework'))).toBe(false);

      const listed = await json(workA, ['list']);
      expect(listed.body.storeChanges.store_id).toBe(STORE_ID);
      expect(listed.body.storeChanges.changes.map((change: { name: string }) => change.name)).toContain(
        'pricing-rework'
      );
    },
    TIMEOUT_MS
  );
  it(
    'leaves a project that sets store: exactly as before: its changes live in the store',
    async () => {
      const pointer = path.join(base, 'pointer-only');
      await write(path.join(pointer, 'openspec', 'config.yaml'), `store: ${STORE_ID}\n`);

      const listed = await json(pointer, ['list']);
      expect(listed.body.root).toEqual({ path: store, source: 'declared', store_id: STORE_ID });
      expect(listed.body.storeChanges).toBeUndefined();

      const created = await json(pointer, ['new', 'change', 'central-change']);
      expect(created.result.exitCode, created.result.stderr).toBe(0);
      expect(existsSync(path.join(store, 'openspec', 'changes', 'central-change'))).toBe(true);
      expect(existsSync(path.join(pointer, 'openspec', 'changes'))).toBe(false);
      expect(
        await fs.readFile(path.join(store, 'openspec', 'changes', 'central-change', '.openspec.yaml'), 'utf8')
      ).not.toContain('specs_revision');
    },
    TIMEOUT_MS
  );
});
