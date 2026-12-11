/**
 * Dedicated store checkouts (#2390) through the built CLI, against real Git.
 *
 * Covers the issue's "Done when" real-Git cases (worktrees made outside
 * OpenSpec, separate clones, branch switching, a nested worktree, a moved
 * checkout, a copied project directory), every command that accepts
 * `--store`, and the registered and unregistered machine states.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import { isolatedGitEnv } from '../helpers/store-git.js';

const STORE = 'team-specs';
const DEDICATED_CONFIG = `store:\n  id: ${STORE}\n  checkout: dedicated\n`;

/** Every command that accepts --store, in a form that needs no existing change. */
const JSON_ROOT_COMMANDS: string[][] = [
  ['list', '--json'],
  ['list', '--specs', '--json'],
  ['show', 'demo', '--json'],
  ['validate', '--all', '--json'],
  ['archive', 'demo', '--json'],
  ['status', '--json'],
  ['status', '--change', 'demo', '--json'],
  ['instructions', 'create', '--json'],
  ['instructions', 'proposal', '--change', 'demo', '--json'],
  ['instructions', 'apply', '--change', 'demo', '--json'],
  ['instructions', 'archive', '--change', 'demo', '--json'],
  ['lifecycle', 'actions', '--json'],
  ['schemas', '--json'],
  ['new', 'change', 'demo', '--json'],
  ['doctor', '--json'],
  ['context', '--json'],
];

/**
 * Commands whose JSON carries no `root` once the root resolves, with the
 * status codes they then report. `status` without a change lists the root's
 * changes in a `change_error`.
 */
const ROOTLESS_JSON = new Map<string, string[]>([
  ['show demo --json', []],
  ['status --json', ['change_error']],
  ['schemas --json', []],
]);

describe('dedicated store checkouts: CLI and real Git', { timeout: 120_000 }, () => {
  let tempDir: string;
  let env: NodeJS.ProcessEnv;
  let unregisteredEnv: NodeJS.ProcessEnv;
  let registered: string;
  let app: string;

  beforeEach(async () => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-dedicated-cli-'))
    );
    env = {
      ...isolatedGitEnv(tempDir),
      XDG_DATA_HOME: path.join(tempDir, 'xdg-data'),
      XDG_CONFIG_HOME: path.join(tempDir, 'xdg-config'),
      OPEN_SPEC_INTERACTIVE: '0',
      OPENSPEC_TELEMETRY: '0',
    };
    // A machine that never registered the store: same checkouts, empty registry.
    unregisteredEnv = { ...env, XDG_DATA_HOME: path.join(tempDir, 'xdg-data-empty') };

    registered = path.join(tempDir, 'stores', STORE);
    const setup = await runCLI(['store', 'setup', STORE, '--path', registered, '--json'], {
      cwd: tempDir,
      env,
    });
    expect(setup.exitCode, setup.stdout + setup.stderr).toBe(0);

    // The code repo: one commit without openspec/ (kept as `old-branch`),
    // then the commit that opts in to dedicated checkouts.
    app = path.join(tempDir, 'app');
    fs.mkdirSync(app);
    git(app, 'init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(app, 'README.md'), 'app\n');
    git(app, 'add', '.');
    git(app, 'commit', '-qm', 'init');
    git(app, 'branch', 'old-branch');
    fs.mkdirSync(path.join(app, 'openspec'));
    fs.writeFileSync(path.join(app, 'openspec', 'config.yaml'), DEDICATED_CONFIG);
    git(app, 'add', '.');
    git(app, 'commit', '-qm', 'use dedicated store checkouts');
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  function git(cwd: string, ...args: string[]): string {
    return execFileSync('git', args, {
      cwd,
      env: { ...process.env, ...env },
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  }

  const cli = (cwd: string, args: string[], withEnv = env): Promise<RunCLIResult> =>
    runCLI(args, { cwd, env: withEnv });

  async function json(cwd: string, args: string[], withEnv = env): Promise<any> {
    const result = await cli(cwd, args, withEnv);
    try {
      return JSON.parse(result.stdout);
    } catch {
      throw new Error(`not JSON from ${args.join(' ')}: ${result.stdout}\n${result.stderr}`);
    }
  }

  async function bind(cwd: string, target: string, withEnv = env): Promise<any> {
    const result = await cli(cwd, ['store', 'bind', target, '--json'], withEnv);
    expect(result.exitCode, result.stdout + result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  }

  /** A store checkout as a Git worktree of the registered checkout. */
  function storeWorktree(name: string): string {
    const target = path.join(tempDir, 'stores', name);
    git(registered, 'worktree', 'add', '-q', target, '-b', `plan/${name}`);
    return target;
  }

  /** A store checkout as a separate clone. */
  function storeClone(target: string): string {
    git(tempDir, 'clone', '-q', registered, target);
    return fs.realpathSync.native(target);
  }

  function codeWorktree(name: string): string {
    const target = path.join(tempDir, name);
    git(app, 'worktree', 'add', '-q', target, '-b', `feat/${name}`);
    return target;
  }

  const changesIn = (checkout: string) =>
    fs
      .readdirSync(path.join(checkout, 'openspec', 'changes'))
      .filter((name) => name !== 'archive' && !name.startsWith('.'))
      .sort();
  const specsIn = (checkout: string) =>
    fs
      .readdirSync(path.join(checkout, 'openspec', 'specs'))
      .filter((name) => !name.startsWith('.'))
      .sort();
  const archivedIn = (checkout: string) =>
    fs
      .readdirSync(path.join(checkout, 'openspec', 'changes', 'archive'))
      .filter((name) => !name.startsWith('.'))
      .map((name) => name.replace(/^\d{4}-\d{2}-\d{2}-/, ''))
      .sort();
  const bindingFile = (root: string) => path.join(root, 'openspec', '.local', 'store-checkout.yaml');

  /** Propose, apply, and archive one change through the CLI from `cwd`. */
  async function fullCycle(
    cwd: string,
    change: string,
    capability: string,
    withEnv = env,
    flag: string[] = []
  ): Promise<void> {
    const created = await json(cwd, ['new', 'change', change, '--json', ...flag], withEnv);
    expect(created.status ?? []).toEqual([]);
    const changeDir = path.join(created.root.path, 'openspec', 'changes', change);

    fs.writeFileSync(
      path.join(changeDir, 'proposal.md'),
      `## Why\n\nA reason long enough to satisfy validation for ${change}.\n\n## What Changes\n\n- Adds ${capability}.\n\n## Capabilities\n\n### New Capabilities\n\n- \`${capability}\`: demo.\n\n### Modified Capabilities\n\nNone.\n\n## Impact\n\nNone.\n`
    );
    fs.mkdirSync(path.join(changeDir, 'specs', capability), { recursive: true });
    fs.writeFileSync(
      path.join(changeDir, 'specs', capability, 'spec.md'),
      `## Purpose\n\nDemo capability ${capability} used to prove checkout isolation end to end.\n\n## ADDED Requirements\n\n### Requirement: ${capability} works\n\nThe system SHALL do ${capability}.\n\n#### Scenario: It works\n\n- **WHEN** it runs\n- **THEN** it works\n`
    );
    fs.writeFileSync(path.join(changeDir, 'tasks.md'), '## 1. Work\n\n- [ ] 1.1 Do it\n');

    const validated = await cli(cwd, ['validate', change, '--strict', ...flag], withEnv);
    expect(validated.exitCode, validated.stdout + validated.stderr).toBe(0);

    const apply = await json(cwd, ['instructions', 'apply', '--change', change, '--json', ...flag], withEnv);
    expect(apply.root.path).toBe(created.root.path);
    fs.writeFileSync(path.join(changeDir, 'tasks.md'), '## 1. Work\n\n- [x] 1.1 Do it\n');
    const status = await json(cwd, ['status', '--change', change, '--json', ...flag], withEnv);
    expect(status.root.path).toBe(created.root.path);

    const archived = await cli(cwd, ['archive', change, '--yes', '--json', ...flag], withEnv);
    expect(archived.exitCode, archived.stdout + archived.stderr).toBe(0);
    expect(JSON.parse(archived.stdout).root.path).toBe(created.root.path);
  }

  describe('unbound directory', () => {
    it.each([['without --store', []], ['with --store', ['--store', STORE]]] as const)(
      'every root-resolving command fails with store_checkout_unbound %s',
      async (_label, flag) => {
        const sub = path.join(app, 'src');
        fs.mkdirSync(sub);

        for (const args of JSON_ROOT_COMMANDS) {
          const result = await cli(sub, [...args, ...flag]);
          const label = args.join(' ');
          expect(result.exitCode, label).toBe(1);
          const payload = JSON.parse(result.stdout);
          expect(payload.status, label).toHaveLength(1);
          expect(payload.status[0].code, label).toBe('store_checkout_unbound');
          expect(payload.status[0].recovery, label).toBe('agent');
          expect(payload.status[0].store, label).toEqual({
            id: STORE,
            project: app,
            registered_path: registered,
          });
          expect(payload.status[0].fix, label).toContain('openspec store bind <new-path>');
          if ('root' in payload) {
            expect(payload.root, label).toBeNull();
          }
        }

        const view = await cli(sub, ['view', ...flag]);
        expect(view.exitCode).toBe(1);
        expect(view.stderr).toContain('needs its own checkout');
        expect(view.stderr).toContain('Fix: Create a new, separate checkout');

        // Nothing was written anywhere: not the registered checkout, not the project.
        expect(git(registered, 'status', '--porcelain')).toBe('');
        expect(changesIn(registered)).toEqual([]);
        expect(git(app, 'status', '--porcelain')).toBe('');
        expect(fs.existsSync(path.join(app, 'openspec', '.local'))).toBe(false);
      }
    );

    it('reports the same error when the store is not registered, without registry facts', async () => {
      const payload = await json(app, ['list', '--json'], unregisteredEnv);
      expect(payload.root).toBeNull();
      expect(payload.status[0].code).toBe('store_checkout_unbound');
      expect(payload.status[0].store).toEqual({ id: STORE, project: app });
    });

    it('init installs integrations without a binding', async () => {
      const initialized = await cli(app, ['init', '.', '--tools', 'claude']);
      expect(initialized.exitCode, initialized.stdout + initialized.stderr).toBe(0);
      expect(
        fs.existsSync(path.join(app, '.claude', 'skills', 'openspec-propose', 'SKILL.md'))
      ).toBe(true);
      expect(fs.readFileSync(path.join(app, 'openspec', 'config.yaml'), 'utf-8')).toBe(
        DEDICATED_CONFIG
      );
      expect(fs.readdirSync(path.join(app, 'openspec'))).toEqual(['config.yaml']);
      expect((await json(app, ['list', '--json'])).status[0].code).toBe('store_checkout_unbound');

      // The installed project check carries the rule agents act on.
      const skill = fs.readFileSync(
        path.join(app, '.claude', 'skills', 'openspec-apply-change', 'SKILL.md'),
        'utf-8'
      );
      expect(skill).toContain('has `recovery: agent`, follow its `fix`');
      expect(skill).not.toContain('store_checkout_');
    });

    it('init also works once bound, and from an unregistered machine', async () => {
      await bind(app, storeWorktree('app'));
      const before = fs.readFileSync(bindingFile(app), 'utf-8');
      expect((await cli(app, ['init', '.', '--tools', 'claude'])).exitCode).toBe(0);
      expect(fs.readFileSync(bindingFile(app), 'utf-8')).toBe(before);

      const fresh = codeWorktree('fresh');
      const initialized = await cli(fresh, ['init', '.', '--tools', 'claude'], unregisteredEnv);
      expect(initialized.exitCode, initialized.stdout + initialized.stderr).toBe(0);
      expect(fs.existsSync(path.join(fresh, '.claude', 'skills', 'openspec-propose'))).toBe(true);
    });

    it('init still refuses a store map it cannot trust', async () => {
      fs.writeFileSync(
        path.join(app, 'openspec', 'config.yaml'),
        `store:\n  id: ${STORE}\n  checkout: isolated\n`
      );
      const result = await cli(app, ['init', '.', '--tools', 'claude']);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("'shared' or 'dedicated'");
      expect(fs.existsSync(path.join(app, '.claude'))).toBe(false);
    });
  });

  describe('bound directory', () => {
    it.each([['without --store', []], ['with --store', ['--store', STORE]]] as const)(
      'every root-resolving command uses the bound checkout %s',
      async (_label, flag) => {
        const checkout = storeWorktree('app');
        await bind(app, checkout);
        const sub = path.join(app, 'src');
        fs.mkdirSync(sub);
        const expectedRoot = {
          path: checkout,
          source: 'declared',
          store_id: STORE,
          binding: bindingFile(app),
        };

        // `new change demo` first, so the commands that need a change have one.
        const ordered = [
          ['new', 'change', 'demo', '--json'],
          ...JSON_ROOT_COMMANDS.filter((args) => args[0] !== 'new' && args[0] !== 'archive'),
        ];
        for (const args of ordered) {
          const result = await cli(sub, [...args, ...flag]);
          if (args[0] === 'new') {
            // `show` needs a proposal to read.
            fs.writeFileSync(
              path.join(checkout, 'openspec', 'changes', 'demo', 'proposal.md'),
              '## Why\n\nDemo.\n\n## What Changes\n\n- Demo.\n'
            );
          }
          const label = `${args.join(' ')}: ${result.stdout.slice(0, 300)} ${result.stderr.slice(0, 300)}`;
          const payload = JSON.parse(result.stdout);
          const codes = (payload.status ?? []).map((entry: any) => entry.code);
          expect(codes.filter((code: string) => code?.startsWith('store_checkout_')), label).toEqual([]);
          if (ROOTLESS_JSON.has(args.join(' '))) {
            expect((payload.status ?? []).map((entry: any) => entry.code), label).toEqual(
              ROOTLESS_JSON.get(args.join(' '))
            );
            continue;
          }
          expect(
            { path: payload.root?.path, source: payload.root?.source, store_id: payload.root?.store_id, binding: payload.root?.binding },
            label
          ).toEqual(expectedRoot);
        }
        expect(changesIn(checkout)).toEqual(['demo']);
        expect(changesIn(registered)).toEqual([]);
        expect(git(registered, 'status', '--porcelain')).toBe('');
        expect(git(app, 'status', '--porcelain', '--', '.', ':!src')).toBe('');

        const view = await cli(sub, ['view', ...flag]);
        expect(view.exitCode).toBe(0);
        expect(view.stdout).toContain('demo');
      }
    );

    it('human output names the store, the checkout, and the binding file', async () => {
      const checkout = storeWorktree('app');
      await bind(app, checkout);
      const listed = await cli(app, ['list']);
      expect(listed.exitCode).toBe(0);
      expect(listed.stderr).toContain(`Using OpenSpec root: ${STORE} (${checkout})`);
      expect(listed.stderr).toContain(`Bound in: ${bindingFile(app)}`);
    });

    it('doctor shows the bound path and the binding file', async () => {
      const checkout = storeWorktree('app');
      await bind(app, checkout);

      const report = await json(app, ['doctor', '--json']);
      expect(report.root).toMatchObject({
        path: checkout,
        source: 'declared',
        store_id: STORE,
        binding: bindingFile(app),
        healthy: true,
      });

      const human = await cli(app, ['doctor']);
      expect(human.exitCode).toBe(0);
      expect(human.stdout).toContain(`Location: ${checkout}`);
      expect(human.stdout).toContain(`Bound checkout: ${checkout}`);
      expect(human.stdout).toContain(`Binding file: ${bindingFile(app)}`);

      // A shared project's report is unchanged: no binding lines or field.
      const plain = path.join(tempDir, 'plain');
      fs.mkdirSync(path.join(plain, 'openspec'), { recursive: true });
      fs.writeFileSync(path.join(plain, 'openspec', 'config.yaml'), `store: ${STORE}\n`);
      const plainReport = await json(plain, ['doctor', '--json']);
      expect(plainReport.root.path).toBe(registered);
      expect('binding' in plainReport.root).toBe(false);
      expect((await cli(plain, ['doctor'])).stdout).not.toContain('Bind');
    });

    it('references in the bound checkout keep resolving through the registry', async () => {
      const upstream = path.join(tempDir, 'stores', 'upstream-specs');
      expect(
        (await cli(tempDir, ['store', 'setup', 'upstream-specs', '--path', upstream, '--json'])).exitCode
      ).toBe(0);
      // A second, unregistered checkout of the referenced store must not be picked.
      storeClone(path.join(tempDir, 'stores', 'upstream-clone'));

      const checkout = storeWorktree('app');
      fs.writeFileSync(
        path.join(checkout, 'openspec', 'config.yaml'),
        'schema: spec-driven\nreferences:\n  - upstream-specs\n'
      );
      await bind(app, checkout);

      const report = await json(app, ['doctor', '--json']);
      expect(report.references).toHaveLength(1);
      expect(report.references[0]).toMatchObject({ store_id: 'upstream-specs', root: upstream });
      expect(report.references[0].status).toEqual([]);
    });
  });

  describe('store bind and unbind commands', () => {
    it('report what they did, in JSON and for people', async () => {
      const checkout = storeWorktree('app');
      const sub = path.join(app, 'src');
      fs.mkdirSync(sub);

      const bound = await cli(sub, ['store', 'bind', path.relative(sub, checkout), '--json']);
      expect(bound.exitCode).toBe(0);
      expect(JSON.parse(bound.stdout)).toEqual({
        store: STORE,
        project: app,
        path: checkout,
        binding: bindingFile(app),
        changed: true,
        status: [],
      });

      const again = await cli(app, ['store', 'bind', checkout]);
      expect(again.exitCode).toBe(0);
      expect(again.stdout).toContain(`Store '${STORE}' is already bound to ${checkout}`);

      const refused = await cli(app, ['store', 'bind', registered, '--json']);
      expect(refused.exitCode).toBe(1);
      const refusedPayload = JSON.parse(refused.stdout);
      expect(refusedPayload).toMatchObject({ store: null, project: null, path: null, binding: null });
      expect(refusedPayload.status[0].code).toBe('store_bind_registered_checkout');

      const refusedHuman = await cli(app, ['store', 'bind', registered]);
      expect(refusedHuman.exitCode).toBe(1);
      expect(refusedHuman.stderr).toContain('registered (shared) checkout');
      expect(refusedHuman.stderr).toContain('Fix:');

      const unbound = await cli(sub, ['store', 'unbind', '--json']);
      expect(JSON.parse(unbound.stdout)).toEqual({
        project: app,
        path: checkout,
        removed: true,
        status: [],
      });
      expect(fs.existsSync(path.join(checkout, 'openspec', 'config.yaml'))).toBe(true);

      const nothing = await cli(app, ['store', 'unbind']);
      expect(nothing.exitCode).toBe(0);
      expect(nothing.stdout).toContain('No store checkout binding');
    });

    it('bind works with spaces in every path', async () => {
      const spaced = path.join(tempDir, 'my app');
      git(app, 'worktree', 'add', '-q', spaced, '-b', 'feat/spaced');
      const checkout = storeClone(path.join(tempDir, 'stores', 'team specs clone'));
      const sub = path.join(spaced, 'sub folder');
      fs.mkdirSync(sub);

      const bound = await bind(sub, path.relative(sub, checkout));
      expect(bound).toMatchObject({ project: spaced, path: checkout, changed: true });
      expect((await json(sub, ['list', '--json'])).root.path).toBe(checkout);
      expect(git(spaced, 'status', '--porcelain', '--', '.', ':!sub folder')).toBe('');
    });

    it('store register refuses a pointer project with a bad store map', async () => {
      const bad = path.join(tempDir, 'bad');
      fs.mkdirSync(path.join(bad, 'openspec'), { recursive: true });
      fs.writeFileSync(path.join(bad, 'openspec', 'config.yaml'), 'store:\n  checkout: dedicated\n');
      const result = await json(bad, ['store', 'register', '.', '--id', 'bad', '--json']);
      expect(result.status[0].code).toBe('invalid_store_pointer');
      expect(result.status[0].message).toContain('a store map needs an id');
    });
  });

  describe.each([
    ['registered', () => env],
    ['unregistered', () => unregisteredEnv],
  ] as const)('parallel copies of the code repo (store %s)', (_label, getEnv) => {
    it('two worktrees and a clone each propose, apply, and archive without touching each other or the registered checkout', async () => {
      const withEnv = getEnv();
      const registeredHead = git(registered, 'rev-parse', 'HEAD');

      // Worktree A: store checkout is a Git worktree outside the project.
      const a = codeWorktree('wt-a');
      const checkoutA = storeWorktree('a');
      // Worktree B: store checkout is a clone inside the project.
      const b = codeWorktree('wt-b');
      const checkoutB = storeClone(path.join(b, 'openspec', '.local', STORE));
      // A separate clone of the code repo, with a sibling clone of the store.
      const c = path.join(tempDir, 'app-clone');
      git(tempDir, 'clone', '-q', app, c);
      const checkoutC = storeClone(path.join(tempDir, 'stores', 'clone-c'));

      for (const dir of [a, b, c]) {
        expect((await json(dir, ['list', '--json'], withEnv)).status[0].code).toBe(
          'store_checkout_unbound'
        );
      }
      await bind(a, checkoutA, withEnv);
      await bind(b, path.join('openspec', '.local', STORE), withEnv);
      await bind(c, checkoutC, withEnv);

      // Interleaved, with --store on one of them, as agents do.
      await fullCycle(a, 'change-a', 'cap-a', withEnv);
      await fullCycle(b, 'change-b', 'cap-b', withEnv, ['--store', STORE]);
      await fullCycle(c, 'change-c', 'cap-c', withEnv);

      expect(specsIn(checkoutA)).toEqual(['cap-a']);
      expect(specsIn(checkoutB)).toEqual(['cap-b']);
      expect(specsIn(checkoutC)).toEqual(['cap-c']);
      expect(archivedIn(checkoutA)).toEqual(['change-a']);
      expect(archivedIn(checkoutB)).toEqual(['change-b']);
      expect(archivedIn(checkoutC)).toEqual(['change-c']);
      for (const checkout of [checkoutA, checkoutB, checkoutC]) {
        expect(changesIn(checkout)).toEqual([]);
      }

      // The registered checkout: same commit, clean tree, no planning files.
      expect(git(registered, 'rev-parse', 'HEAD')).toBe(registeredHead);
      expect(git(registered, 'status', '--porcelain')).toBe('');
      expect(specsIn(registered)).toEqual([]);
      expect(archivedIn(registered)).toEqual([]);

      // No code repo copy shows the binding or the in-project checkout.
      for (const dir of [app, a, b, c]) {
        expect(git(dir, 'status', '--porcelain'), dir).toBe('');
      }
    });
  });

  describe('real-Git cases', () => {
    it('a worktree made outside OpenSpec does not inherit the main checkout binding', async () => {
      const mainCheckout = storeWorktree('main');
      await bind(app, mainCheckout);
      const wt = codeWorktree('wt');

      const unbound = await json(wt, ['list', '--json']);
      expect(unbound.status[0].code).toBe('store_checkout_unbound');
      expect(unbound.status[0].store.project).toBe(wt);
      // The main checkout is unaffected.
      expect((await json(app, ['list', '--json'])).root.path).toBe(mainCheckout);
    });

    it('a worktree may bind another worktree checkout on purpose', async () => {
      const checkout = storeWorktree('shared-on-purpose');
      const a = codeWorktree('wt-a');
      const b = codeWorktree('wt-b');
      await bind(a, checkout);
      await bind(b, checkout);
      await cli(a, ['new', 'change', 'from-a']);
      expect((await json(b, ['list', '--json'])).changes.map((c: any) => c.name)).toEqual(['from-a']);
    });

    it('branch switching keeps the binding', async () => {
      const checkout = storeWorktree('app');
      await bind(app, checkout);
      await cli(app, ['new', 'change', 'kept']);

      git(app, 'checkout', '-q', '-b', 'feat/other');
      const switched = await json(app, ['list', '--json']);
      expect(switched.root.path).toBe(checkout);
      expect(switched.changes.map((c: any) => c.name)).toEqual(['kept']);

      // A branch from before the project opted in has no config, so it is not
      // a dedicated project there. The ignored binding survives the round trip.
      git(app, 'checkout', '-q', 'old-branch');
      expect(fs.existsSync(path.join(app, 'openspec', 'config.yaml'))).toBe(false);
      expect(fs.existsSync(bindingFile(app))).toBe(true);
      const old = await json(app, ['list', '--json']);
      expect(old.root).toBeNull();
      expect(old.status[0].code).toBe('no_root_with_registered_stores');

      git(app, 'checkout', '-q', 'main');
      expect((await json(app, ['list', '--json'])).root.path).toBe(checkout);
      expect(git(app, 'status', '--porcelain')).toBe('');
    });

    it('a nested worktree with no openspec/ fails instead of using the outer binding', async () => {
      await bind(app, storeWorktree('app'));
      const nested = path.join(app, '.worktrees', 'old');
      git(app, 'worktree', 'add', '-q', nested, 'old-branch');
      expect(fs.existsSync(path.join(nested, 'openspec'))).toBe(false);

      for (const flag of [[], ['--store', STORE]]) {
        const payload = await json(nested, ['list', '--json', ...flag]);
        expect(payload.root).toBeNull();
        expect(payload.status[0].code).toBe('store_checkout_project_mismatch');
        expect(payload.status[0].message).toContain(nested);
      }
      const bindAttempt = await json(nested, ['store', 'bind', storeWorktree('other'), '--json']);
      expect(bindAttempt.status[0].code).toBe('store_checkout_project_mismatch');
      const unbindAttempt = await json(nested, ['store', 'unbind', '--json']);
      expect(unbindAttempt.status[0].code).toBe('store_checkout_project_mismatch');
      expect(fs.existsSync(bindingFile(app))).toBe(true);
    });

    it('a nested worktree with its own openspec/ is its own project', async () => {
      const outer = storeWorktree('outer');
      await bind(app, outer);
      const nested = path.join(app, '.worktrees', 'feature');
      git(app, 'worktree', 'add', '-q', nested, '-b', 'feat/nested');

      expect((await json(nested, ['list', '--json'])).status[0].code).toBe('store_checkout_unbound');
      const inner = storeWorktree('inner');
      await bind(nested, inner);
      expect((await json(nested, ['list', '--json'])).root.path).toBe(inner);
      expect((await json(app, ['list', '--json'])).root.path).toBe(outer);
    });

    it('a submodule with no openspec/ fails in a dedicated project', async () => {
      await bind(app, storeWorktree('app'));
      const lib = path.join(tempDir, 'lib');
      fs.mkdirSync(lib);
      git(lib, 'init', '-q', '-b', 'main');
      fs.writeFileSync(path.join(lib, 'lib.txt'), 'lib\n');
      git(lib, 'add', '.');
      git(lib, 'commit', '-qm', 'lib');
      git(app, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib, 'vendor/lib');

      const payload = await json(path.join(app, 'vendor', 'lib'), ['list', '--json']);
      expect(payload.status[0].code).toBe('store_checkout_project_mismatch');
      expect((await json(path.join(app, 'vendor'), ['list', '--json'])).root).not.toBeNull();
    });

    it('a moved checkout is a broken binding until it is back', async () => {
      const c = path.join(tempDir, 'app-clone');
      git(tempDir, 'clone', '-q', app, c);
      const checkout = storeClone(path.join(tempDir, 'stores', 'clone-c'));
      await bind(c, checkout);
      const moved = path.join(tempDir, 'stores', 'moved');
      fs.renameSync(checkout, moved);

      for (const flag of [[], ['--store', STORE]]) {
        const payload = await json(c, ['status', '--json', ...flag]);
        expect(payload.status[0].code).toBe('store_checkout_binding_invalid');
        expect(payload.status[0].fix).toContain('Do not create a replacement checkout');
        expect(payload.status[0].store).toEqual({ id: STORE, project: c, bound_path: checkout });
      }
      // Never the registered checkout, and no silent rebind to the new place.
      const rebind = await json(c, ['store', 'bind', moved, '--json']);
      expect(rebind.status[0].code).toBe('store_bind_already_bound');
      expect(git(registered, 'status', '--porcelain')).toBe('');

      fs.renameSync(moved, checkout);
      expect((await json(c, ['status', '--json'])).root.path).toBe(checkout);
    });

    it('a copied project directory cannot reuse the original binding', async () => {
      const c = path.join(tempDir, 'app-clone');
      git(tempDir, 'clone', '-q', app, c);
      const checkout = storeClone(path.join(tempDir, 'stores', 'clone-c'));
      await bind(c, checkout);

      const copy = path.join(tempDir, 'app-copy');
      fs.cpSync(c, copy, { recursive: true });
      const payload = await json(copy, ['list', '--json']);
      expect(payload.root).toBeNull();
      expect(payload.status[0].code).toBe('store_checkout_binding_invalid');
      expect(payload.status[0].message).toContain(`the binding was made for ${c}`);

      // The user's way out: unbind in the copy, then bind its own checkout.
      expect((await cli(copy, ['store', 'unbind'])).exitCode).toBe(0);
      const own = storeClone(path.join(tempDir, 'stores', 'clone-copy'));
      await bind(copy, own);
      expect((await json(copy, ['list', '--json'])).root.path).toBe(own);
      expect((await json(c, ['list', '--json'])).root.path).toBe(checkout);
    });

    it('a checkout inside the project is ignored by Git once bound and goes away with the worktree', async () => {
      const wt = codeWorktree('wt');
      const inside = path.join(wt, 'openspec', '.local', STORE);
      storeClone(inside);
      // Before the bind, Git sees the new folder.
      expect(git(wt, 'status', '--porcelain')).toContain('openspec/.local/');

      await bind(wt, inside);
      expect(git(wt, 'status', '--porcelain')).toBe('');
      await cli(wt, ['new', 'change', 'local-work']);
      expect(git(wt, 'status', '--porcelain')).toBe('');
      expect(changesIn(inside)).toEqual(['local-work']);

      // From inside the checkout, with and without the flag, stay in it.
      for (const flag of [[], ['--store', STORE]]) {
        const payload = await json(path.join(inside, 'openspec'), ['list', '--json', ...flag]);
        expect(payload.root.path).toBe(fs.realpathSync.native(inside));
      }

      // What the docs warn about: removing the worktree needs no --force and
      // takes the checkout, including uncommitted planning work, with it.
      git(app, 'worktree', 'remove', wt);
      expect(fs.existsSync(wt)).toBe(false);
    });

    it('a project in a monorepo subfolder binds per worktree of the monorepo', async () => {
      const mono = path.join(tempDir, 'mono');
      fs.mkdirSync(path.join(mono, 'packages', 'api', 'openspec'), { recursive: true });
      fs.mkdirSync(path.join(mono, 'packages', 'web'), { recursive: true });
      fs.writeFileSync(path.join(mono, 'packages', 'api', 'openspec', 'config.yaml'), DEDICATED_CONFIG);
      fs.writeFileSync(path.join(mono, 'packages', 'web', 'index.js'), '');
      git(mono, 'init', '-q', '-b', 'main');
      git(mono, 'add', '.');
      git(mono, 'commit', '-qm', 'init');
      const api = path.join(mono, 'packages', 'api');
      const checkout = storeWorktree('mono-api');

      const bound = await bind(path.join(api, 'openspec'), checkout);
      expect(bound.project).toBe(api);
      expect((await json(api, ['list', '--json'])).root.path).toBe(checkout);
      expect(git(mono, 'status', '--porcelain')).toBe('');
      expect(fs.existsSync(path.join(mono, 'openspec'))).toBe(false);

      // The repo root and a sibling package are not the project.
      for (const dir of [mono, path.join(mono, 'packages', 'web')]) {
        expect((await json(dir, ['list', '--json'])).status[0].code).toBe(
          'no_root_with_registered_stores'
        );
      }

      // A second worktree of the monorepo has its own, unbound, project path.
      const monoWt = path.join(tempDir, 'mono-wt');
      git(mono, 'worktree', 'add', '-q', monoWt, '-b', 'feat/x');
      const other = await json(path.join(monoWt, 'packages', 'api'), ['list', '--json']);
      expect(other.status[0].code).toBe('store_checkout_unbound');
      expect(other.status[0].store.project).toBe(path.join(monoWt, 'packages', 'api'));
    });

    it.skipIf(process.platform === 'win32')(
      'a project opened through a symlink uses the same binding',
      async () => {
        const checkout = storeWorktree('app');
        const link = path.join(tempDir, 'app-link');
        fs.symlinkSync(app, link, 'dir');
        const bound = await bind(link, checkout);
        expect(bound.project).toBe(app);
        expect((await json(link, ['list', '--json'])).root.path).toBe(checkout);
        expect((await json(app, ['list', '--json'])).root.path).toBe(checkout);
      }
    );

    it('config.yml works the same as config.yaml', async () => {
      git(app, 'mv', 'openspec/config.yaml', 'openspec/config.yml');
      git(app, 'commit', '-qm', 'rename config');
      const unbound = await json(app, ['list', '--json']);
      expect(unbound.status[0].code).toBe('store_checkout_unbound');

      const checkout = storeWorktree('app');
      await bind(app, checkout);
      expect((await json(app, ['list', '--json'])).root.path).toBe(checkout);
    });
  });

  describe('--store from inside a checkout', () => {
    it('uses the enclosing checkout, not the registered one, for every command', async () => {
      const checkout = storeWorktree('standalone');
      const inside = path.join(checkout, 'openspec');
      const ordered = [
        ['new', 'change', 'demo', '--json'],
        ...JSON_ROOT_COMMANDS.filter((args) => args[0] !== 'new' && args[0] !== 'archive'),
      ];
      for (const args of ordered) {
        const result = await cli(inside, [...args, '--store', STORE]);
        if (args[0] === 'new') {
          // `show` needs a proposal to read.
          fs.writeFileSync(
            path.join(checkout, 'openspec', 'changes', 'demo', 'proposal.md'),
            '## Why\n\nDemo.\n\n## What Changes\n\n- Demo.\n'
          );
        }
        const payload = JSON.parse(result.stdout);
        if (ROOTLESS_JSON.has(args.join(' '))) {
          expect((payload.status ?? []).map((entry: any) => entry.code), args.join(' ')).toEqual(
            ROOTLESS_JSON.get(args.join(' '))
          );
          continue;
        }
        expect(payload.root, args.join(' ')).toMatchObject({
          path: checkout,
          source: 'store',
          store_id: STORE,
        });
        expect('binding' in payload.root).toBe(false);
      }
      expect(changesIn(checkout)).toEqual(['demo']);
      expect(changesIn(registered)).toEqual([]);

      // Outside any checkout the flag still means the registered checkout.
      expect((await json(tempDir, ['list', '--json', '--store', STORE])).root.path).toBe(registered);
    });
  });

  describe('projects on the plain store form', () => {
    it('resolve to the registered checkout and never create local state', async () => {
      for (const [name, config] of [
        ['plain', `store: ${STORE}\n`],
        ['shared-map', `store:\n  id: ${STORE}\n  checkout: shared\n`],
      ] as const) {
        const project = path.join(tempDir, name);
        fs.mkdirSync(path.join(project, 'openspec'), { recursive: true });
        fs.writeFileSync(path.join(project, 'openspec', 'config.yaml'), config);
        git(project, 'init', '-q', '-b', 'main');

        for (const flag of [[], ['--store', STORE]]) {
          const payload = await json(project, ['list', '--json', ...flag]);
          expect(payload.root).toEqual({
            path: registered,
            source: flag.length ? 'store' : 'declared',
            store_id: STORE,
          });
        }
        const refused = await json(project, ['store', 'bind', storeWorktree(name), '--json']);
        expect(refused.status[0].code).toBe('store_bind_not_dedicated');
        expect(fs.readdirSync(path.join(project, 'openspec'))).toEqual(['config.yaml']);
      }
    });
  });
});
