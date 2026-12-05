import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  resolveOpenSpecRoot,
  RootSelectionError,
} from '../../src/core/root-selection.js';
import { readProjectConfig } from '../../src/core/project-config.js';
import { registerStore, writeStoreMetadataState } from '../../src/core/store/index.js';
import { createOpenSpecRoot } from '../helpers/openspec-fixtures.js';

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

    it('reports where to place the existing checkout without guessing a Git command', async () => {
      await createRegisteredStore('global/team-specs', 'team-specs');
      const project = createProject('worktree with space', pointer('.planning'));
      const target = path.join(project, '.planning');
      for (const store of [undefined, 'team-specs']) {
        const error = await expectError(
          resolveOpenSpecRoot({ startPath: project, globalDataDir, store }),
          'store_checkout_missing'
        );
        expect(error.diagnostic.target).toBe('store.path');
        expect(error.diagnostic.fix).toContain(target);
        expect(error.diagnostic.fix).not.toMatch(/git (clone|worktree|-C)/);
        expect(error.message).toContain('Nothing was written.');
      }
      expect(fs.existsSync(target)).toBe(false);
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
        expect(error.message).toContain('a mapping with id and an optional path');
        await expectError(
          resolveOpenSpecRoot({ store: 'team-specs', startPath: project, globalDataDir }),
          'invalid_store_pointer'
        );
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

});
