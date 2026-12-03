import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  listDeclaredStorePaths,
  resolveOpenSpecRoot,
  RootSelectionError,
} from '../../src/core/root-selection.js';
import { assembleReferenceIndex } from '../../src/core/references.js';
import { readProjectConfig } from '../../src/core/project-config.js';
import { registerStore, writeStoreMetadataState } from '../../src/core/store/index.js';
import { envWithoutGitRepoLocation } from '../../src/core/store/git.js';
import { createOpenSpecRoot, writeSpec } from '../helpers/openspec-fixtures.js';

/**
 * Where a store id turns into a directory (#2336, #1714): a path the
 * project declares, then the checkout the command runs in, then the
 * machine registry. A declared path never falls back.
 */
describe('store checkout location', () => {
  let tempDir: string;
  let globalDataDir: string;
  let savedXdgDataHome: string | undefined;
  let savedXdgConfigHome: string | undefined;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-store-location-'))
    );
    globalDataDir = path.join(tempDir, 'global-data');
    savedXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = path.join(tempDir, 'xdg');
    savedXdgConfigHome = process.env.XDG_CONFIG_HOME;
    process.env.XDG_CONFIG_HOME = path.join(tempDir, 'xdg-config');
  });

  afterEach(() => {
    if (savedXdgDataHome === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = savedXdgDataHome;
    if (savedXdgConfigHome === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = savedXdgConfigHome;
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  /** A healthy checkout of store `id` at `relativePath`, not registered. */
  async function createCheckout(relativePath: string, id: string): Promise<string> {
    const root = path.join(tempDir, relativePath);
    createOpenSpecRoot(root);
    await writeStoreMetadataState(root, { version: 1, id });
    return root;
  }

  async function createRegisteredStore(relativePath: string, id: string): Promise<string> {
    const root = await createCheckout(relativePath, id);
    await registerStore({ id, localPath: root, globalDataDir });
    return root;
  }

  function createProject(relativePath: string, configBody: string): string {
    const dir = path.join(tempDir, relativePath);
    fs.mkdirSync(path.join(dir, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'openspec', 'config.yaml'), configBody);
    return dir;
  }

  const pointer = (storePath: string) => `store:\n  id: team-specs\n  path: ${storePath}\n`;

  async function expectError(promise: Promise<unknown>, code: string): Promise<RootSelectionError> {
    const error = await promise.then(
      () => null,
      (caught: unknown) => caught
    );
    expect(error).toBeInstanceOf(RootSelectionError);
    expect((error as RootSelectionError).diagnostic.code).toBe(code);
    return error as RootSelectionError;
  }

  /** Fix text quotes a path for the local shell; Windows paths always need it. */
  const q = (value: string): string => (process.platform === 'win32' ? `"${value}"` : value);

  function git(cwd: string, ...args: string[]): string {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf-8',
      env: {
        ...envWithoutGitRepoLocation(),
        GIT_AUTHOR_NAME: 'test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    });
  }

  describe('a path the project declares', () => {
    it('gives two projects with the same store id their own checkouts, over a registration of that id', async () => {
      const registered = await createRegisteredStore('global/team-specs', 'team-specs');
      const projectA = createProject('wt-a', pointer('.planning'));
      const projectB = createProject('wt-b', pointer('.planning'));
      const checkoutA = await createCheckout('wt-a/.planning', 'team-specs');
      const checkoutB = await createCheckout('wt-b/.planning', 'team-specs');

      const rootA = await resolveOpenSpecRoot({ startPath: projectA, globalDataDir });
      const rootB = await resolveOpenSpecRoot({ startPath: projectB, globalDataDir });

      expect(rootA.path).toBe(checkoutA);
      expect(rootB.path).toBe(checkoutB);
      expect(rootA.path).not.toBe(registered);
      expect(rootA.source).toBe('declared');
      expect(rootA.storeId).toBe('team-specs');
      expect(rootA.storeLocation).toEqual({
        source: 'project',
        definedIn: path.join(projectA, 'openspec', 'config.yaml'),
        declaredPath: checkoutA,
      });
    });

    it('resolves without any registration, from a nested directory, relative to the project', async () => {
      const project = createProject('ws/app', pointer('../planning'));
      const checkout = await createCheckout('ws/planning', 'team-specs');
      const nested = path.join(project, 'src', 'deep');
      fs.mkdirSync(nested, { recursive: true });

      const root = await resolveOpenSpecRoot({ startPath: nested, globalDataDir });

      expect(root.path).toBe(checkout);
    });

    it('applies to an explicit --store for the same id', async () => {
      await createRegisteredStore('global/team-specs', 'team-specs');
      const project = createProject('wt-a', pointer('.planning'));
      const checkout = await createCheckout('wt-a/.planning', 'team-specs');

      const root = await resolveOpenSpecRoot({
        store: 'team-specs',
        startPath: project,
        globalDataDir,
      });

      expect(root.source).toBe('store');
      expect(root.path).toBe(checkout);
      expect(root.storeLocation?.source).toBe('project');
    });

    it('accepts an absolute path and a path with spaces', async () => {
      const checkout = await createCheckout('plans with space/team', 'team-specs');
      const project = createProject('wt-a', pointer(JSON.stringify(checkout)));

      const root = await resolveOpenSpecRoot({ startPath: project, globalDataDir });

      expect(root.path).toBe(checkout);
    });

    it('follows a symlink at the declared path and reports the real checkout', async () => {
      const project = createProject('wt-a', pointer('.planning'));
      const checkout = await createCheckout('external/team-specs', 'team-specs');
      fs.symlinkSync(checkout, path.join(project, '.planning'), 'junction');

      const root = await resolveOpenSpecRoot({ startPath: project, globalDataDir });

      expect(root.path).toBe(checkout);
      expect(root.storeLocation?.declaredPath).toBe(path.join(project, '.planning'));
    });

    it('stops with a worktree command when the checkout is missing and the store is registered', async () => {
      const registered = await createRegisteredStore('global/team-specs', 'team-specs');
      const project = createProject('wt-a', pointer('.planning'));

      const error = await expectError(
        resolveOpenSpecRoot({ startPath: project, globalDataDir }),
        'store_checkout_missing'
      );

      const target = path.join(project, '.planning');
      expect(error.diagnostic.target).toBe('store.path');
      expect(error.diagnostic.fix).toBe(`git -C ${q(registered)} worktree add --detach ${q(target)}`);
      expect(error.message).toContain(target);
      expect(error.message).toContain(path.join(project, 'openspec', 'config.yaml'));
      expect(error.message).toContain('Nothing was written.');
      // Resolution is read-only: it never creates the checkout it could not find.
      expect(fs.existsSync(target)).toBe(false);
    });

    it('matches the project branch in the fix, and reuses a branch the store already has', async () => {
      const registered = await createRegisteredStore('global/team-specs', 'team-specs');
      git(registered, 'init', '-q', '-b', 'main');
      git(registered, 'add', '-A');
      git(registered, 'commit', '-q', '-m', 'init');
      const project = createProject('wt-a', pointer('.planning'));
      git(project, 'init', '-q', '-b', 'feat-login');
      const target = path.join(project, '.planning');

      const fresh = await expectError(
        resolveOpenSpecRoot({ startPath: project, globalDataDir }),
        'store_checkout_missing'
      );
      expect(fresh.diagnostic.fix).toBe(
        `git -C ${q(registered)} worktree add ${q(target)} -b feat-login`
      );

      git(registered, 'branch', 'feat-login');
      const existing = await expectError(
        resolveOpenSpecRoot({ startPath: project, globalDataDir }),
        'store_checkout_missing'
      );
      expect(existing.diagnostic.fix).toBe(
        `git -C ${q(registered)} worktree add ${q(target)} feat-login`
      );
    });

    it('names a new branch when the store already has the project branch checked out, and the fix runs', async () => {
      const registered = await createRegisteredStore('global/team-specs', 'team-specs');
      git(registered, 'init', '-q', '-b', 'main');
      git(registered, 'add', '-A');
      git(registered, 'commit', '-q', '-m', 'init');
      const project = createProject('web-app', pointer('.planning'));
      git(project, 'init', '-q', '-b', 'main');
      const target = path.join(project, '.planning');

      const error = await expectError(
        resolveOpenSpecRoot({ startPath: project, globalDataDir }),
        'store_checkout_missing'
      );
      // Git refuses to check out one branch in two worktrees.
      expect(error.diagnostic.fix).toBe(
        `git -C ${q(registered)} worktree add ${q(target)} -b web-app-main`
      );

      git(registered, 'worktree', 'add', '-q', target, '-b', 'web-app-main');
      const root = await resolveOpenSpecRoot({ startPath: project, globalDataDir });
      expect(root.path).toBe(target);
      expect(root.storeLocation?.source).toBe('project');
    });

    it('offers a clone when only a remote is declared, and plain words when nothing is known', async () => {
      const withRemote = createProject(
        'wt-a',
        'store:\n  id: team-specs\n  path: .planning\n  remote: git@example.com:acme/team-specs.git\n'
      );
      const bare = createProject('wt-b', pointer('.planning'));
      const hostile = createProject(
        'wt-c',
        'store:\n  id: team-specs\n  path: .planning\n  remote: "--upload-pack=evil"\n'
      );

      const clone = await expectError(
        resolveOpenSpecRoot({ startPath: withRemote, globalDataDir }),
        'store_checkout_missing'
      );
      expect(clone.diagnostic.fix).toBe(
        `git clone -- git@example.com:acme/team-specs.git ${q(path.join(withRemote, '.planning'))}`
      );

      for (const project of [bare, hostile]) {
        const error = await expectError(
          resolveOpenSpecRoot({ startPath: project, globalDataDir }),
          'store_checkout_missing'
        );
        expect(error.diagnostic.fix).toBe(
          `Put a checkout of store 'team-specs' at ${path.join(project, '.planning')}.`
        );
      }
    });

    it('never falls back to the registration: wrong store, plain folder, and unhealthy root all stop', async () => {
      const registered = await createRegisteredStore('global/team-specs', 'team-specs');

      const wrongId = createProject('wt-a', pointer('.planning'));
      await createCheckout('wt-a/.planning', 'other-store');
      const wrong = await expectError(
        resolveOpenSpecRoot({ startPath: wrongId, globalDataDir }),
        'store_identity_mismatch'
      );
      expect(wrong.message).toContain("is a checkout of store 'other-store', not 'team-specs'");

      const plainFolder = createProject('wt-b', pointer('.planning'));
      fs.mkdirSync(path.join(plainFolder, '.planning'));
      await expectError(
        resolveOpenSpecRoot({ startPath: plainFolder, globalDataDir }),
        'store_identity_mismatch'
      );

      const unhealthy = createProject('wt-c', pointer('.planning'));
      fs.mkdirSync(path.join(unhealthy, '.planning'));
      await writeStoreMetadataState(path.join(unhealthy, '.planning'), {
        version: 1,
        id: 'team-specs',
      });
      await expectError(
        resolveOpenSpecRoot({ startPath: unhealthy, globalDataDir }),
        'unhealthy_store_root'
      );

      // The same failures hold when the id is named with --store.
      await expectError(
        resolveOpenSpecRoot({ store: 'team-specs', startPath: wrongId, globalDataDir }),
        'store_identity_mismatch'
      );
      expect(fs.readdirSync(path.join(registered, 'openspec', 'changes'))).toEqual(['archive']);
    });

    it('rejects a malformed mapping instead of treating it as a plain root', async () => {
      await createRegisteredStore('global/team-specs', 'team-specs');
      const bodies = [
        'store:\n  id: team-specs\n  path: [oops]\n',
        'store:\n  id: team-specs\n  path: ""\n',
        'store:\n  path: .planning\n',
        'store:\n  id: team-specs\n  binding: required\n',
      ];
      for (const [index, body] of bodies.entries()) {
        const project = createProject(`bad-${index}`, body);
        const error = await expectError(
          resolveOpenSpecRoot({ startPath: project, globalDataDir }),
          'invalid_store_pointer'
        );
        expect(error.message).toContain('a mapping with id and an optional path and remote');
      }
    });

    it('keeps a mapping without a path on the registry, like the string form', async () => {
      const registered = await createRegisteredStore('global/team-specs', 'team-specs');
      const project = createProject('app', 'store:\n  id: team-specs\n');

      const root = await resolveOpenSpecRoot({ startPath: project, globalDataDir });

      expect(root.path).toBe(registered);
      expect(root.storeLocation).toEqual({ source: 'registry' });
      expect(readProjectConfig(project)?.store).toBe('team-specs');
    });

    it('does not read declarations above the nearest project', async () => {
      const registered = await createRegisteredStore('global/team-specs', 'team-specs');
      createProject('outer', pointer('.planning'));
      await createCheckout('outer/.planning', 'team-specs');
      const inner = createProject('outer/inner', 'store: team-specs\n');

      const root = await resolveOpenSpecRoot({ startPath: inner, globalDataDir });

      expect(root.path).toBe(registered);
    });
  });

  describe('the checkout the command runs in (#1714)', () => {
    it('keeps --store inside a second checkout of that store', async () => {
      const registered = await createRegisteredStore('stores/team-specs', 'team-specs');
      const second = await createCheckout('stores/team-specs-b', 'team-specs');
      const nested = path.join(second, 'openspec', 'changes');

      const root = await resolveOpenSpecRoot({
        store: 'team-specs',
        startPath: nested,
        globalDataDir,
      });

      expect(root.path).toBe(second);
      expect(root.path).not.toBe(registered);
      expect(root.source).toBe('store');
      expect(root.storeLocation).toEqual({ source: 'enclosing' });
    });

    it('works for a checkout whose store is not registered at all', async () => {
      const checkout = await createCheckout('clone/team-specs', 'team-specs');

      const root = await resolveOpenSpecRoot({
        store: 'team-specs',
        startPath: checkout,
        globalDataDir,
      });

      expect(root.path).toBe(checkout);
    });

    it('still reaches another store by id through the registry', async () => {
      const other = await createRegisteredStore('stores/other', 'other');
      const here = await createCheckout('stores/team-specs', 'team-specs');

      const root = await resolveOpenSpecRoot({ store: 'other', startPath: here, globalDataDir });

      expect(root.path).toBe(other);
      expect(root.storeLocation).toEqual({ source: 'registry' });
    });

    it('stops on a broken enclosing checkout instead of jumping to the registered one', async () => {
      await createRegisteredStore('stores/team-specs', 'team-specs');
      const broken = path.join(tempDir, 'stores', 'team-specs-b');
      fs.mkdirSync(broken, { recursive: true });
      await writeStoreMetadataState(broken, { version: 1, id: 'team-specs' });

      const error = await expectError(
        resolveOpenSpecRoot({ store: 'team-specs', startPath: broken, globalDataDir }),
        'unhealthy_store_root'
      );
      expect(error.diagnostic.fix).toBe(`Repair the store checkout at ${broken}.`);
    });
  });

  describe('references', () => {
    const SPEC = '# auth\n\n## Purpose\nLogin rules.\n\n## Requirements\n';

    it('resolve a declared path against the root that declares it, without the registry', async () => {
      const registeredUpstream = await createRegisteredStore('global/platform', 'platform');
      writeSpec(registeredUpstream, 'registered-only', SPEC);
      const local = path.join(tempDir, 'ws', 'app');
      createOpenSpecRoot(local);
      fs.writeFileSync(
        path.join(local, 'openspec', 'config.yaml'),
        'schema: spec-driven\nreferences:\n  - id: platform\n    path: ../platform\n'
      );
      const sibling = await createCheckout('ws/platform', 'platform');
      writeSpec(sibling, 'auth', SPEC);

      const root = await resolveOpenSpecRoot({ startPath: local, globalDataDir });
      const index = await assembleReferenceIndex({
        references: readProjectConfig(local)?.references ?? [],
        resolvedRoot: root,
        globalDataDir,
      });

      expect(index).toHaveLength(1);
      expect(index[0].root).toBe(sibling);
      expect(index[0].specs?.map((spec) => spec.id)).toEqual(['auth']);

      // The fetch recipe (`--store platform`) lands on the same checkout.
      const fetched = await resolveOpenSpecRoot({ store: 'platform', startPath: local, globalDataDir });
      expect(fetched.path).toBe(sibling);
    });

    it('warn, and never substitute the registered checkout, when the declared path is empty', async () => {
      await createRegisteredStore('global/platform', 'platform');
      const local = path.join(tempDir, 'ws', 'app');
      createOpenSpecRoot(local);
      fs.writeFileSync(
        path.join(local, 'openspec', 'config.yaml'),
        'schema: spec-driven\nreferences:\n  - id: platform\n    path: ../platform\n    remote: git@example.com:acme/platform.git\n'
      );

      const root = await resolveOpenSpecRoot({ startPath: local, globalDataDir });
      const index = await assembleReferenceIndex({
        references: readProjectConfig(local)?.references ?? [],
        resolvedRoot: root,
        globalDataDir,
      });

      const missing = path.join(tempDir, 'ws', 'platform');
      expect(index[0].root).toBeUndefined();
      expect(index[0].status[0].code).toBe('reference_unresolved');
      expect(index[0].status[0].message).toContain(missing);
      expect(index[0].status[0].fix).toContain('git clone -- git@example.com:acme/platform.git');
    });

    it('declared by the store a project points at apply to that project too', async () => {
      const project = createProject('wt-a', pointer('.planning'));
      const checkout = await createCheckout('wt-a/.planning', 'team-specs');
      fs.writeFileSync(
        path.join(checkout, 'openspec', 'config.yaml'),
        'schema: spec-driven\nreferences:\n  - id: platform\n    path: ../platform\n'
      );
      const upstream = await createCheckout('wt-a/platform', 'platform');

      const declared = await listDeclaredStorePaths(project, globalDataDir);
      expect(declared.map((entry) => [entry.id, entry.absolutePath])).toEqual([
        ['team-specs', checkout],
        ['platform', upstream],
      ]);

      const fetched = await resolveOpenSpecRoot({ store: 'platform', startPath: project, globalDataDir });
      expect(fetched.path).toBe(upstream);
    });
  });
});
