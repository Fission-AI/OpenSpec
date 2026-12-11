/**
 * Dedicated store checkouts (#2390), at the resolver and bind API.
 *
 * Each describe block maps to one heading of the issue's "Required behavior".
 * Real-Git and whole-CLI cases live in
 * test/commands/dedicated-store-checkout.test.ts.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

import {
  resolveOpenSpecRoot,
  RootSelectionError,
  toRootOutput,
  type RootSelectionDiagnostic,
} from '../../../src/core/root-selection.js';
import { bindStoreCheckout, unbindStoreCheckout } from '../../../src/core/store/bind.js';
import { writeStoreCheckoutBinding } from '../../../src/core/store/binding.js';
import { StoreError } from '../../../src/core/store/errors.js';
import {
  writeStoreMetadataState,
  writeStoreRegistryState,
} from '../../../src/core/store/foundation.js';
import { readProjectConfig, readStorePointer } from '../../../src/core/project-config.js';

const DEDICATED = 'store:\n  id: team-specs\n  checkout: dedicated\n';
const symlinkIt = process.platform === 'win32' ? it.skip : it;

describe('store checkout: dedicated', () => {
  let tempDir: string;
  let globalDataDir: string;
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-dedicated-')));
    globalDataDir = path.join(tempDir, 'global-data');
    saved = {
      XDG_DATA_HOME: process.env.XDG_DATA_HOME,
      XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    };
    process.env.XDG_DATA_HOME = path.join(tempDir, 'xdg');
    process.env.XDG_CONFIG_HOME = path.join(tempDir, 'xdg-config');
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  async function storeCheckoutAt(root: string, id = 'team-specs'): Promise<string> {
    fs.mkdirSync(path.join(root, 'openspec', 'specs'), { recursive: true });
    fs.mkdirSync(path.join(root, 'openspec', 'changes', 'archive'), { recursive: true });
    fs.writeFileSync(path.join(root, 'openspec', 'config.yaml'), 'schema: spec-driven\n');
    await writeStoreMetadataState(root, { version: 1, id });
    return root;
  }

  const storeCheckout = (name: string, id = 'team-specs') =>
    storeCheckoutAt(path.join(tempDir, 'stores', name), id);

  async function register(
    stores: Record<string, { root: string; remote?: string }>
  ): Promise<void> {
    await writeStoreRegistryState(
      {
        version: 1,
        stores: Object.fromEntries(
          Object.entries(stores).map(([id, { root, remote }]) => [
            id,
            { backend: { type: 'git', local_path: root, ...(remote ? { remote } : {}) } },
          ])
        ),
      },
      { globalDataDir }
    );
  }

  function project(name: string, config = DEDICATED, configName = 'config.yaml'): string {
    const root = path.join(tempDir, name);
    fs.mkdirSync(path.join(root, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(root, 'openspec', configName), config);
    return root;
  }

  async function failure(run: Promise<unknown>): Promise<RootSelectionDiagnostic> {
    try {
      await run;
    } catch (error) {
      if (error instanceof RootSelectionError || error instanceof StoreError) {
        return error.diagnostic as RootSelectionDiagnostic;
      }
      throw error;
    }
    throw new Error('expected a failure, but the call succeeded');
  }

  const codeOf = async (run: Promise<unknown>) => (await failure(run)).code;

  const resolve = (startPath: string, store?: string) =>
    resolveOpenSpecRoot({ startPath, globalDataDir, ...(store ? { store } : {}) });
  const bind = (cwd: string, targetPath: string) =>
    bindStoreCheckout({ cwd, targetPath, globalDataDir });
  const bindingFile = (root: string) => path.join(root, 'openspec', '.local', 'store-checkout.yaml');

  describe('config', () => {
    it('plain id and the shared map forms use the registered checkout and need no binding', async () => {
      const registered = await storeCheckout('registered');
      await register({ 'team-specs': { root: registered } });

      for (const [name, config] of [
        ['plain', 'store: team-specs\n'],
        ['map-shared', 'store:\n  id: team-specs\n  checkout: shared\n'],
        ['map-id-only', 'store:\n  id: team-specs\n'],
        ['flow-map', 'store: { id: team-specs, checkout: shared }\n'],
      ] as const) {
        const root = await resolve(project(name, config));
        expect(root.path).toBe(registered);
        expect(root.source).toBe('declared');
        expect(root.bindingPath).toBeUndefined();
        expect(toRootOutput(root)).toEqual({
          path: registered,
          source: 'declared',
          store_id: 'team-specs',
        });
        expect(fs.existsSync(path.join(tempDir, name, 'openspec', '.local'))).toBe(false);
      }
    });

    it('a shared project ignores a leftover binding file', async () => {
      const registered = await storeCheckout('registered');
      await register({ 'team-specs': { root: registered } });
      const app = project('app');
      await bind(app, await storeCheckout('a'));
      fs.writeFileSync(path.join(app, 'openspec', 'config.yaml'), 'store: team-specs\n');

      expect((await resolve(app)).path).toBe(registered);
    });

    it('reads the dedicated map from config.yml as well as config.yaml', async () => {
      const app = project('app', DEDICATED, 'config.yml');
      expect(readStorePointer(app)).toEqual({
        value: 'team-specs',
        checkout: 'dedicated',
        filePath: path.join(app, 'openspec', 'config.yml'),
      });
      const unbound = await failure(resolve(app));
      expect(unbound.code).toBe('store_checkout_unbound');

      const checkout = await storeCheckout('a');
      await bind(app, checkout);
      expect((await resolve(app)).path).toBe(checkout);
    });

    it('fails closed on a store map it cannot trust', async () => {
      const bad: Array<[string, string]> = [
        ['unknown checkout value', 'store:\n  id: team-specs\n  checkout: isolated\n'],
        ['missing id', 'store:\n  checkout: dedicated\n'],
        ['misspelled key', 'store:\n  id: team-specs\n  chekout: dedicated\n'],
        ['extra key', 'store:\n  id: team-specs\n  checkout: dedicated\n  path: ../x\n'],
        ['non-string id', 'store:\n  id: 7\n  checkout: dedicated\n'],
        ['non-string checkout', 'store:\n  id: team-specs\n  checkout: true\n'],
        ['empty checkout', 'store:\n  id: team-specs\n  checkout: ""\n'],
        ['null checkout', 'store:\n  id: team-specs\n  checkout:\n'],
        ['wrong case', 'store:\n  id: team-specs\n  checkout: Dedicated\n'],
        ['list', 'store:\n  - team-specs\n'],
        ['empty map', 'store: {}\n'],
      ];
      // A registered store must not rescue a bad map as a default.
      await register({ 'team-specs': { root: await storeCheckout('registered') } });
      for (const [label, config] of bad) {
        const app = project(`bad-${bad.findIndex(([l]) => l === label)}`, config);
        const diagnostic = await failure(resolve(app));
        expect(diagnostic.code, label).toBe('invalid_store_pointer');
        expect(diagnostic.message, label).toContain(path.join(app, 'openspec', 'config.yaml'));
        expect(await codeOf(resolve(app, undefined)), label).toBe('invalid_store_pointer');
      }
    });

    it('the general config reader accepts a valid map and keeps it', async () => {
      const app = project('app');
      expect(readProjectConfig(app)?.store).toEqual({ id: 'team-specs', checkout: 'dedicated' });
    });

    it('an invalid store id in the map is rejected, not resolved', async () => {
      expect(
        await codeOf(resolve(project('app', 'store:\n  id: ../escape\n  checkout: dedicated\n')))
      ).toBe('invalid_store_id');
    });
  });

  describe('binding', () => {
    it('records the store, the checkout, and the project directory it was made for', async () => {
      const app = project('app');
      const checkout = await storeCheckout('a');
      const result = await bind(app, checkout);

      expect(result).toEqual({
        store: 'team-specs',
        project: app,
        path: checkout,
        binding: bindingFile(app),
        changed: true,
      });
      expect(parseYaml(fs.readFileSync(bindingFile(app), 'utf-8'))).toEqual({
        version: 1,
        store: 'team-specs',
        path: checkout,
        project: app,
      });
    });

    it('lives in openspec/.local, a folder that ignores itself', async () => {
      const app = project('app');
      await bind(app, await storeCheckout('a'));

      const local = path.join(app, 'openspec', '.local');
      expect(fs.readdirSync(local).sort()).toEqual(['.gitignore', 'store-checkout.yaml']);
      expect(fs.readFileSync(path.join(local, '.gitignore'), 'utf-8')).toBe('*\n');
      // Nothing outside .local is touched, including the project .gitignore.
      expect(fs.readdirSync(app)).toEqual(['openspec']);
      expect(fs.readdirSync(path.join(app, 'openspec')).sort()).toEqual(['.local', 'config.yaml']);
    });

    it('keeps an existing .gitignore in openspec/.local', async () => {
      const app = project('app');
      const local = path.join(app, 'openspec', '.local');
      fs.mkdirSync(local, { recursive: true });
      fs.writeFileSync(path.join(local, '.gitignore'), '*\n!keep\n');
      await bind(app, await storeCheckout('a'));
      expect(fs.readFileSync(path.join(local, '.gitignore'), 'utf-8')).toBe('*\n!keep\n');
    });

    it('writes nothing into the bound checkout', async () => {
      const app = project('app');
      const checkout = await storeCheckout('a');
      const before = fs.readdirSync(checkout, { recursive: true }).sort();
      await bind(app, checkout);
      await resolve(app);
      expect(fs.readdirSync(checkout, { recursive: true }).sort()).toEqual(before);
    });
  });

  describe('store bind', () => {
    it('refuses a path that is not a healthy checkout of the declared store', async () => {
      const app = project('app');

      const otherStore = await storeCheckout('other', 'other-specs');
      const mismatch = await failure(bind(app, otherStore));
      expect(mismatch.code).toBe('store_bind_not_a_checkout');
      expect(mismatch.message).toContain("'other-specs'");

      const noMetadata = path.join(tempDir, 'plain-root');
      fs.mkdirSync(path.join(noMetadata, 'openspec', 'specs'), { recursive: true });
      fs.mkdirSync(path.join(noMetadata, 'openspec', 'changes'), { recursive: true });
      expect(await codeOf(bind(app, noMetadata))).toBe('store_bind_not_a_checkout');

      const unhealthy = path.join(tempDir, 'unhealthy');
      fs.mkdirSync(unhealthy, { recursive: true });
      await writeStoreMetadataState(unhealthy, { version: 1, id: 'team-specs' });
      expect(await codeOf(bind(app, unhealthy))).toBe('store_bind_not_a_checkout');

      expect(await codeOf(bind(app, path.join(tempDir, 'nope')))).toBe('store_bind_path_missing');

      const file = path.join(tempDir, 'a-file');
      fs.writeFileSync(file, '');
      expect(await codeOf(bind(app, file))).toBe('store_bind_not_a_checkout');

      expect(fs.existsSync(path.join(app, 'openspec', '.local'))).toBe(false);
    });

    it('refuses the registered checkout, with no override', async () => {
      const registered = await storeCheckout('registered');
      await register({ 'team-specs': { root: registered } });
      const app = project('app');

      const refused = await failure(bind(app, registered));
      expect(refused.code).toBe('store_bind_registered_checkout');
      expect(fs.existsSync(path.join(app, 'openspec', '.local'))).toBe(false);
      expect(await codeOf(resolve(app))).toBe('store_checkout_unbound');
    });

    symlinkIt('refuses the registered checkout through a symlink', async () => {
      const registered = await storeCheckout('registered');
      await register({ 'team-specs': { root: registered } });
      const link = path.join(tempDir, 'link-to-registered');
      fs.symlinkSync(registered, link, 'dir');
      expect(await codeOf(bind(project('app'), link))).toBe('store_bind_registered_checkout');
    });

    it('works from any subfolder and writes to the project root that declares the store', async () => {
      const app = project('app');
      const sub = path.join(app, 'packages', 'api', 'src');
      fs.mkdirSync(sub, { recursive: true });

      const result = await bind(sub, await storeCheckout('a'));
      expect(result.project).toBe(app);
      expect(result.binding).toBe(bindingFile(app));
      expect(fs.existsSync(path.join(app, 'packages', 'api', 'openspec'))).toBe(false);
      expect(fs.readdirSync(sub)).toEqual([]);
    });

    it('resolves a relative path from the directory the command ran in', async () => {
      const app = project('app');
      const sub = path.join(app, 'packages', 'api');
      fs.mkdirSync(sub, { recursive: true });
      const checkout = await storeCheckout('a');

      const result = await bind(sub, path.relative(sub, checkout));
      expect(result.path).toBe(checkout);
      expect(parseYaml(fs.readFileSync(bindingFile(app), 'utf-8')).path).toBe(checkout);

      // A path that would only exist relative to the project root is missing.
      await unbindStoreCheckout({ cwd: app });
      expect(await codeOf(bind(sub, path.relative(app, checkout)))).toBe('store_bind_path_missing');
    });

    it('binding the same path again does nothing', async () => {
      const app = project('app');
      const checkout = await storeCheckout('a');
      expect((await bind(app, checkout)).changed).toBe(true);
      const before = fs.statSync(bindingFile(app)).mtimeMs;
      const content = fs.readFileSync(bindingFile(app), 'utf-8');

      const again = await bind(path.join(app, 'openspec'), checkout);
      expect(again.changed).toBe(false);
      expect(again.binding).toBe(bindingFile(app));
      expect(fs.statSync(bindingFile(app)).mtimeMs).toBe(before);
      expect(fs.readFileSync(bindingFile(app), 'utf-8')).toBe(content);
    });

    it('refuses a different path until unbind', async () => {
      const app = project('app');
      const first = await storeCheckout('first');
      const second = await storeCheckout('second');
      await bind(app, first);

      const refused = await failure(bind(app, second));
      expect(refused.code).toBe('store_bind_already_bound');
      expect(refused.message).toContain(first);
      expect((await resolve(app)).path).toBe(first);

      await unbindStoreCheckout({ cwd: app });
      expect((await bind(app, second)).changed).toBe(true);
      expect((await resolve(app)).path).toBe(second);
    });

    it('refuses to bind over a binding it cannot read', async () => {
      const app = project('app');
      fs.mkdirSync(path.join(app, 'openspec', '.local'), { recursive: true });
      fs.writeFileSync(bindingFile(app), 'store: [unclosed');
      expect(await codeOf(bind(app, await storeCheckout('a')))).toBe('store_bind_already_bound');
      expect(fs.readFileSync(bindingFile(app), 'utf-8')).toBe('store: [unclosed');
    });

    it('works when the store is not registered on the machine', async () => {
      const app = project('app');
      const checkout = await storeCheckout('only');
      expect((await bind(app, checkout)).changed).toBe(true);
      expect((await resolve(app)).path).toBe(checkout);
    });

    it('leaves no partial binding behind when the write fails', async () => {
      const app = project('app');
      // openspec/.local exists as a file, so the binding cannot be written.
      fs.writeFileSync(path.join(app, 'openspec', '.local'), 'in the way');

      await expect(bind(app, await storeCheckout('a'))).rejects.toThrow();
      expect(fs.readFileSync(path.join(app, 'openspec', '.local'), 'utf-8')).toBe('in the way');
      expect(fs.readdirSync(path.join(app, 'openspec')).sort()).toEqual(['.local', 'config.yaml']);
      expect(await codeOf(resolve(app))).toBe('store_checkout_unbound');
    });

    it('the binding writer never replaces a binding', async () => {
      const app = project('app');
      const first = { store: 'team-specs', path: await storeCheckout('a'), project: app };
      await writeStoreCheckoutBinding(app, first);

      await expect(
        writeStoreCheckoutBinding(app, { ...first, path: await storeCheckout('b') })
      ).rejects.toMatchObject({ code: 'EEXIST' });
      expect(parseYaml(fs.readFileSync(bindingFile(app), 'utf-8')).path).toBe(first.path);
      expect(fs.readdirSync(path.join(app, 'openspec', '.local')).sort()).toEqual([
        '.gitignore',
        'store-checkout.yaml',
      ]);
    });

    it('two binds at once cannot both win', async () => {
      const app = project('app');
      const [a, b] = [await storeCheckout('a'), await storeCheckout('b')];
      const results = await Promise.allSettled([bind(app, a), bind(app, b)]);

      const won = results.filter((result) => result.status === 'fulfilled');
      const lost = results.filter((result) => result.status === 'rejected');
      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(1);
      expect((lost[0] as PromiseRejectedResult).reason.diagnostic.code).toBe(
        'store_bind_already_bound'
      );
      expect((await resolve(app)).path).toBe(
        (won[0] as PromiseFulfilledResult<{ path: string }>).value.path
      );
    });

    it('refuses projects that do not declare a dedicated checkout', async () => {
      const checkout = await storeCheckout('a');
      expect(await codeOf(bind(project('plain', 'store: team-specs\n'), checkout))).toBe(
        'store_bind_not_dedicated'
      );
      expect(
        await codeOf(bind(project('shared', 'store:\n  id: team-specs\n  checkout: shared\n'), checkout))
      ).toBe('store_bind_not_dedicated');
      expect(await codeOf(bind(project('no-store', 'schema: spec-driven\n'), checkout))).toBe(
        'store_bind_not_dedicated'
      );
      expect(
        await codeOf(bind(project('bad', 'store:\n  id: team-specs\n  checkout: nope\n'), checkout))
      ).toBe('store_bind_not_dedicated');

      const realRoot = project('real-root');
      fs.mkdirSync(path.join(realRoot, 'openspec', 'specs'));
      expect(await codeOf(bind(realRoot, checkout))).toBe('store_bind_not_a_pointer_project');

      const nowhere = path.join(tempDir, 'nowhere');
      fs.mkdirSync(nowhere);
      expect(await codeOf(bind(nowhere, checkout))).toBe('store_bind_no_project');

      for (const name of ['plain', 'shared', 'no-store', 'bad', 'real-root']) {
        expect(fs.existsSync(path.join(tempDir, name, 'openspec', '.local'))).toBe(false);
      }
    });

    it('lets two project directories bind the same checkout on purpose', async () => {
      const checkout = await storeCheckout('shared-on-purpose');
      const a = project('app-a');
      const b = project('app-b');
      await bind(a, checkout);
      await bind(b, checkout);
      expect((await resolve(a)).path).toBe(checkout);
      expect((await resolve(b)).path).toBe(checkout);
      expect(fs.existsSync(path.join(checkout, 'openspec', '.local'))).toBe(false);
    });

    it('accepts a checkout inside the project', async () => {
      const app = project('app');
      const checkout = await storeCheckoutAt(path.join(app, 'openspec', '.local', 'team-specs'));
      await bind(app, path.join('openspec', '.local', 'team-specs'));
      expect((await resolve(app)).path).toBe(checkout);
      // From inside that checkout, the checkout itself is the nearest root.
      const inside = await resolve(path.join(checkout, 'openspec', 'specs'));
      expect(inside.path).toBe(checkout);
      expect(inside.source).toBe('nearest');
    });
  });

  describe('store unbind', () => {
    it('forgets the binding and never deletes the checkout', async () => {
      const app = project('app');
      const checkout = await storeCheckoutAt(path.join(app, 'openspec', '.local', 'team-specs'));
      fs.writeFileSync(path.join(checkout, 'openspec', 'specs', 'unpushed.md'), 'work');
      await bind(app, checkout);

      const result = await unbindStoreCheckout({ cwd: path.join(app, 'openspec') });
      expect(result).toEqual({ project: app, path: checkout, removed: true });
      expect(fs.existsSync(bindingFile(app))).toBe(false);
      expect(fs.readFileSync(path.join(checkout, 'openspec', 'specs', 'unpushed.md'), 'utf-8')).toBe(
        'work'
      );
      expect(await codeOf(resolve(app))).toBe('store_checkout_unbound');
    });

    it('reports when there is nothing to forget', async () => {
      const app = project('app');
      expect(await unbindStoreCheckout({ cwd: app })).toEqual({
        project: app,
        path: null,
        removed: false,
      });
    });

    it('removes a binding it cannot read, and one left behind by a config change', async () => {
      const broken = project('broken');
      fs.mkdirSync(path.join(broken, 'openspec', '.local'), { recursive: true });
      fs.writeFileSync(bindingFile(broken), 'not: [valid');
      expect((await unbindStoreCheckout({ cwd: broken })).removed).toBe(true);

      const switched = project('switched');
      await bind(switched, await storeCheckout('a'));
      fs.writeFileSync(path.join(switched, 'openspec', 'config.yaml'), 'store: team-specs\n');
      expect((await unbindStoreCheckout({ cwd: switched })).removed).toBe(true);
    });

    it('fails outside any project', async () => {
      const nowhere = path.join(tempDir, 'nowhere');
      fs.mkdirSync(nowhere);
      expect(await codeOf(unbindStoreCheckout({ cwd: nowhere }))).toBe('store_bind_no_project');
    });
  });

  describe('resolution', () => {
    it('valid binding: the root is the bound checkout, source stays declared, output names the binding file', async () => {
      await register({ 'team-specs': { root: await storeCheckout('registered') } });
      const a = project('app-a');
      const b = project('app-b');
      const checkoutA = await storeCheckout('a');
      const checkoutB = await storeCheckout('b');
      await bind(a, checkoutA);
      await bind(b, checkoutB);

      const rootA = await resolve(path.join(a, 'openspec'));
      expect(toRootOutput(rootA)).toEqual({
        path: checkoutA,
        source: 'declared',
        store_id: 'team-specs',
        binding: bindingFile(a),
      });
      expect(rootA.changesDir).toBe(path.join(checkoutA, 'openspec', 'changes'));
      expect((await resolve(b)).path).toBe(checkoutB);
    });

    it('no binding: fails with store_checkout_unbound and never falls back to the registered checkout', async () => {
      const registered = await storeCheckout('registered');
      await register({
        'team-specs': { root: registered, remote: 'git@example.com:acme/team-specs.git' },
      });
      const app = project('app');
      const sub = path.join(app, 'src');
      fs.mkdirSync(sub);

      const diagnostic = await failure(resolve(sub));
      expect(diagnostic.severity).toBe('error');
      expect(diagnostic.code).toBe('store_checkout_unbound');
      expect(diagnostic.message).toBe("This project needs its own checkout of 'team-specs'.");
      expect(diagnostic.recovery).toBe('agent');
      expect(diagnostic.store).toEqual({
        id: 'team-specs',
        project: app,
        registered_path: registered,
        remote: 'git@example.com:acme/team-specs.git',
      });
      expect(diagnostic.fix).toBe(
        `Create a new, separate checkout of the team-specs repository for this directory. You can base it on the registered checkout at ${registered} (remote: git@example.com:acme/team-specs.git), but that checkout itself cannot be bound. Do not reuse a checkout that already exists unless the user named it. If the user or project has not said where to put it, or you cannot write outside this project, clone it into ${path.join(app, 'openspec', '.local', 'team-specs')} (Git ignores that folder once bound). Then run: openspec store bind <new-path>. If you cannot create it, stop and tell the user.`
      );
    });

    it('the unbound fix gives no Git commands or branch names', async () => {
      await register({ 'team-specs': { root: await storeCheckout('registered') } });
      const { fix } = await failure(resolve(project('app')));
      expect(fix).not.toMatch(/\bgit (clone|worktree|checkout|branch|switch|fetch|pull)\b/i);
      expect(fix).not.toMatch(/\b(main|master)\b/);
    });

    it('uses the remote from the registered checkout metadata when the registry has none', async () => {
      const registered = path.join(tempDir, 'stores', 'registered');
      await storeCheckoutAt(registered);
      await writeStoreMetadataState(registered, {
        version: 1,
        id: 'team-specs',
        remote: 'https://example.com/acme/team-specs.git',
      });
      await register({ 'team-specs': { root: registered } });
      expect((await failure(resolve(project('app')))).store).toEqual({
        id: 'team-specs',
        project: path.join(tempDir, 'app'),
        registered_path: registered,
        remote: 'https://example.com/acme/team-specs.git',
      });
    });

    it('leaves registered_path and remote out when the store is not registered', async () => {
      const app = project('app');
      const diagnostic = await failure(resolve(app));
      expect(diagnostic.code).toBe('store_checkout_unbound');
      expect(diagnostic.store).toEqual({ id: 'team-specs', project: app });
      expect(diagnostic.fix).not.toContain('registered checkout');
      expect(diagnostic.fix).toContain('openspec store bind <new-path>');

      // Another store being registered changes nothing.
      await register({ 'other-specs': { root: await storeCheckout('other', 'other-specs') } });
      expect((await failure(resolve(app))).store).toEqual({ id: 'team-specs', project: app });
    });

    it('a registry that cannot be read is an error, not an unregistered store', async () => {
      const app = project('app');
      const checkout = await storeCheckout('a');
      await bind(app, checkout);
      fs.mkdirSync(path.join(globalDataDir, 'stores'), { recursive: true });
      fs.writeFileSync(path.join(globalDataDir, 'stores', 'registry.yaml'), 'stores: [unclosed');

      // The registered-checkout check cannot run, so neither path may proceed.
      const resolved = await failure(resolve(app));
      expect(resolved.code).not.toMatch(/^store_checkout_/);
      expect(resolved.recovery).toBeUndefined();
      await unbindStoreCheckout({ cwd: app });
      await expect(bind(app, checkout)).rejects.toThrow();
      expect(fs.existsSync(bindingFile(app))).toBe(false);
    });

    describe('broken binding fails with store_checkout_binding_invalid', () => {
      const STOP = 'Stop and tell the user. Do not create a replacement checkout';

      it('checkout gone, and working again once it is back', async () => {
        const app = project('app');
        const checkout = await storeCheckout('a');
        await bind(app, checkout);

        fs.renameSync(checkout, `${checkout}-moved`);
        const gone = await failure(resolve(app));
        expect(gone.code).toBe('store_checkout_binding_invalid');
        expect(gone.message).toBe(
          `This project's store checkout is unavailable: ${checkout} no longer exists.`
        );
        expect(gone.fix).toContain(STOP);
        expect(gone.recovery).toBe('user');
        expect(gone.store).toEqual({ id: 'team-specs', project: app, bound_path: checkout });
        // The moved checkout cannot be bound over the stale binding either.
        expect(await codeOf(bind(app, `${checkout}-moved`))).toBe('store_bind_already_bound');

        fs.renameSync(`${checkout}-moved`, checkout);
        expect((await resolve(app)).path).toBe(checkout);
      });

      it('checkout unhealthy', async () => {
        const app = project('app');
        const checkout = await storeCheckout('a');
        await bind(app, checkout);

        fs.rmSync(path.join(checkout, 'openspec'), { recursive: true });
        const unhealthy = await failure(resolve(app));
        expect(unhealthy.code).toBe('store_checkout_binding_invalid');
        expect(unhealthy.message).toContain('not a healthy OpenSpec root');
      });

      it('checkout lost its store metadata', async () => {
        const app = project('app');
        const checkout = await storeCheckout('a');
        await bind(app, checkout);
        fs.rmSync(path.join(checkout, '.openspec-store'), { recursive: true });
        expect(await codeOf(resolve(app))).toBe('store_checkout_binding_invalid');
      });

      it('wrong store: the checkout now belongs to another store', async () => {
        const app = project('app');
        const checkout = await storeCheckout('a');
        await bind(app, checkout);
        await writeStoreMetadataState(checkout, { version: 1, id: 'other-specs' });
        const wrong = await failure(resolve(app));
        expect(wrong.code).toBe('store_checkout_binding_invalid');
        expect(wrong.message).toContain("'other-specs'");
      });

      it('wrong store: the project now declares another store', async () => {
        const app = project('app');
        await bind(app, await storeCheckout('a'));
        fs.writeFileSync(
          path.join(app, 'openspec', 'config.yaml'),
          'store:\n  id: other-specs\n  checkout: dedicated\n'
        );
        const wrong = await failure(resolve(app));
        expect(wrong.code).toBe('store_checkout_binding_invalid');
        expect(wrong.message).toContain("the binding is for store 'team-specs'");
      });

      it('made for another directory: a copied project', async () => {
        const app = project('app');
        const checkout = await storeCheckout('a');
        await bind(app, checkout);
        const copy = path.join(tempDir, 'app-copy');
        fs.cpSync(app, copy, { recursive: true });

        const copied = await failure(resolve(copy));
        expect(copied.code).toBe('store_checkout_binding_invalid');
        expect(copied.message).toContain(`the binding was made for ${app}`);
        expect(copied.fix).toContain(STOP);
        // The original keeps working.
        expect((await resolve(app)).path).toBe(checkout);
      });

      it('made for another directory: a moved project', async () => {
        const app = project('app');
        await bind(app, await storeCheckout('a'));
        const moved = path.join(tempDir, 'app-moved');
        fs.renameSync(app, moved);
        expect(await codeOf(resolve(moved))).toBe('store_checkout_binding_invalid');
      });

      it('binding file unreadable or incomplete', async () => {
        const app = project('app');
        fs.mkdirSync(path.join(app, 'openspec', '.local'), { recursive: true });
        for (const content of ['store: [unclosed', '', 'store: team-specs\n', '- a\n- b\n']) {
          fs.writeFileSync(bindingFile(app), content);
          expect(await codeOf(resolve(app)), JSON.stringify(content)).toBe(
            'store_checkout_binding_invalid'
          );
        }
      });

      it('the bound checkout later became the registered one', async () => {
        const app = project('app');
        const checkout = await storeCheckout('a');
        await bind(app, checkout);
        await register({ 'team-specs': { root: checkout } });

        const shared = await failure(resolve(app));
        expect(shared.code).toBe('store_checkout_binding_invalid');
        expect(shared.message).toContain('registered (shared) checkout');
      });
    });

    describe('nested Git checkout with no openspec/ of its own', () => {
      it('fails, for a .git file (worktree, submodule) and a .git folder (clone)', async () => {
        const app = project('app');
        await bind(app, await storeCheckout('a'));

        const worktree = path.join(app, '.worktrees', 'old');
        fs.mkdirSync(path.join(worktree, 'src'), { recursive: true });
        fs.writeFileSync(path.join(worktree, '.git'), 'gitdir: elsewhere\n');
        const clone = path.join(app, 'vendor', 'lib');
        fs.mkdirSync(path.join(clone, '.git'), { recursive: true });

        for (const start of [worktree, path.join(worktree, 'src'), clone]) {
          const diagnostic = await failure(resolve(start));
          expect(diagnostic.code).toBe('store_checkout_project_mismatch');
          expect(diagnostic.recovery).toBe('user');
          expect(diagnostic.store).toEqual({ id: 'team-specs', project: app });
        }
        // A plain subfolder, and the folder holding the nested checkout, are fine.
        expect((await resolve(path.join(app, '.worktrees'))).source).toBe('declared');
        expect((await resolve(path.join(app, 'vendor'))).source).toBe('declared');
      });

      it('fails before the binding is read, so an unbound project reports the mismatch too', async () => {
        const app = project('app');
        const nested = path.join(app, 'nested');
        fs.mkdirSync(path.join(nested, '.git'), { recursive: true });
        expect(await codeOf(resolve(nested))).toBe('store_checkout_project_mismatch');
      });

      it('bind and unbind refuse to cross the boundary', async () => {
        const app = project('app');
        const first = await storeCheckout('first');
        await bind(app, first);
        const nested = path.join(app, 'nested');
        fs.mkdirSync(path.join(nested, '.git'), { recursive: true });

        expect(await codeOf(bind(nested, await storeCheckout('second')))).toBe(
          'store_checkout_project_mismatch'
        );
        expect(await codeOf(unbindStoreCheckout({ cwd: nested }))).toBe(
          'store_checkout_project_mismatch'
        );
        expect((await resolve(app)).path).toBe(first);
      });

      it('a nested checkout with its own openspec/ uses its own binding', async () => {
        const app = project('app');
        await bind(app, await storeCheckout('outer'));
        const nested = project(path.join('app', 'nested'));
        fs.mkdirSync(path.join(nested, '.git'));

        expect(await codeOf(resolve(nested))).toBe('store_checkout_unbound');
        const inner = await storeCheckout('inner');
        await bind(nested, inner);
        expect((await resolve(nested)).path).toBe(inner);
      });

      it('applies to dedicated projects only', async () => {
        const registered = await storeCheckout('registered');
        await register({ 'team-specs': { root: registered } });
        const app = project('app', 'store: team-specs\n');
        const nested = path.join(app, 'nested');
        fs.mkdirSync(path.join(nested, '.git'), { recursive: true });

        expect((await resolve(nested)).path).toBe(registered);
        expect((await resolve(nested, 'team-specs')).path).toBe(registered);
      });

      it('a project in a monorepo subfolder is not nested under its own repository root', async () => {
        const repo = path.join(tempDir, 'mono');
        fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
        const app = project(path.join('mono', 'packages', 'api'));
        const src = path.join(app, 'src', 'deep');
        fs.mkdirSync(src, { recursive: true });
        const checkout = await storeCheckout('a');

        expect((await failure(resolve(src))).store).toEqual({ id: 'team-specs', project: app });
        const result = await bind(src, checkout);
        expect(result.project).toBe(app);
        expect(fs.existsSync(path.join(repo, 'openspec'))).toBe(false);
        expect((await resolve(src)).path).toBe(checkout);
        // A sibling package does not see the binding.
        const sibling = path.join(repo, 'packages', 'web');
        fs.mkdirSync(sibling, { recursive: true });
        expect((await resolve(sibling)).source).toBe('implicit');
      });
    });
  });

  describe('--store <id>', () => {
    it('from a dedicated project that declares that store: uses the binding, or fails the same way', async () => {
      const registered = await storeCheckout('registered');
      await register({ 'team-specs': { root: registered } });
      const app = project('app');
      const sub = path.join(app, 'src');
      fs.mkdirSync(sub);

      const withFlag = await failure(resolve(sub, 'team-specs'));
      const withoutFlag = await failure(resolve(sub));
      expect(withFlag).toEqual(withoutFlag);
      expect(withFlag.code).toBe('store_checkout_unbound');

      const checkout = await storeCheckout('a');
      await bind(app, checkout);
      expect(toRootOutput(await resolve(sub, 'team-specs'))).toEqual(toRootOutput(await resolve(sub)));
      expect((await resolve(sub, 'team-specs')).path).toBe(checkout);

      fs.renameSync(checkout, `${checkout}-gone`);
      expect(await codeOf(resolve(sub, 'team-specs'))).toBe('store_checkout_binding_invalid');
    });

    it('from a nested Git checkout of a dedicated project: fails the same way', async () => {
      const app = project('app');
      await bind(app, await storeCheckout('a'));
      const nested = path.join(app, 'nested');
      fs.mkdirSync(path.join(nested, '.git'), { recursive: true });
      expect(await codeOf(resolve(nested, 'team-specs'))).toBe('store_checkout_project_mismatch');
    });

    it('from inside a checkout of that store: uses that checkout, not the registered one', async () => {
      const registered = await storeCheckout('registered');
      await register({ 'team-specs': { root: registered } });
      const checkout = await storeCheckout('a');

      for (const start of [checkout, path.join(checkout, 'openspec', 'changes')]) {
        const root = await resolve(start, 'team-specs');
        expect(toRootOutput(root)).toEqual({ path: checkout, source: 'store', store_id: 'team-specs' });
      }
      // Inside the registered checkout the answer is unchanged.
      expect((await resolve(registered, 'team-specs')).path).toBe(registered);
    });

    it('from inside a checkout that lives in a dedicated project: uses that checkout', async () => {
      const app = project('app');
      const checkout = await storeCheckoutAt(path.join(app, 'openspec', '.local', 'team-specs'));
      // Even before it is bound, a command run inside it must not jump elsewhere.
      expect((await resolve(checkout, 'team-specs')).path).toBe(checkout);
      await bind(app, checkout);
      expect((await resolve(path.join(checkout, 'openspec'), 'team-specs')).path).toBe(checkout);
    });

    it('elsewhere, and for other stores: uses the registered checkout as before', async () => {
      const registered = await storeCheckout('registered');
      const other = await storeCheckout('other', 'other-specs');
      await register({ 'team-specs': { root: registered }, 'other-specs': { root: other } });
      const app = project('app');
      await bind(app, await storeCheckout('a'));

      expect(toRootOutput(await resolve(tempDir, 'team-specs'))).toEqual({
        path: registered,
        source: 'store',
        store_id: 'team-specs',
      });
      // A different store named from inside the dedicated project.
      expect((await resolve(app, 'other-specs')).path).toBe(other);
      // Inside a checkout of another store, the flag still means the named store.
      expect((await resolve(other, 'team-specs')).path).toBe(registered);
      // A shared project that declares the store.
      expect((await resolve(project('plain', 'store: team-specs\n'), 'team-specs')).path).toBe(
        registered
      );
      expect(await codeOf(resolve(tempDir, 'missing-store'))).toBe('unknown_store');
    });

    it('a store map that cannot be trusted fails with the flag too, never the registered checkout', async () => {
      await register({ 'team-specs': { root: await storeCheckout('registered') } });
      const app = project('app', 'store:\n  id: team-specs\n  checkout: isolated\n');
      expect(await failure(resolve(app, 'team-specs'))).toEqual(await failure(resolve(app)));
      expect(await codeOf(resolve(app, 'team-specs'))).toBe('invalid_store_pointer');
    });

    it('a real root that also declares the store ignores the declaration', async () => {
      const registered = await storeCheckout('registered');
      await register({ 'team-specs': { root: registered } });
      const app = project('app');
      fs.mkdirSync(path.join(app, 'openspec', 'specs'));
      expect((await resolve(app, 'team-specs')).path).toBe(registered);
    });
  });

  describe('paths', () => {
    it('handles spaces in the project, the checkout, and the relative path', async () => {
      const app = project('my app');
      const sub = path.join(app, 'sub folder');
      fs.mkdirSync(sub);
      const checkout = await storeCheckout('team specs checkout');

      const result = await bind(sub, path.relative(sub, checkout));
      expect(result.path).toBe(checkout);
      expect((await resolve(sub)).path).toBe(checkout);
      expect(parseYaml(fs.readFileSync(bindingFile(app), 'utf-8'))).toMatchObject({
        path: checkout,
        project: app,
      });
    });

    symlinkIt('a project reached through a symlink is the same project', async () => {
      const app = project('app');
      const link = path.join(tempDir, 'app-link');
      fs.symlinkSync(app, link, 'dir');
      const checkout = await storeCheckout('a');

      const result = await bind(link, checkout);
      expect(result.project).toBe(app);
      expect((await resolve(link)).path).toBe(checkout);
      expect((await resolve(app)).path).toBe(checkout);
      expect((await bind(app, checkout)).changed).toBe(false);
    });

    symlinkIt('a checkout bound through a symlink is stored and compared by its real path', async () => {
      const app = project('app');
      const checkout = await storeCheckout('a');
      const link = path.join(tempDir, 'checkout-link');
      fs.symlinkSync(checkout, link, 'dir');

      expect((await bind(app, link)).path).toBe(checkout);
      expect((await bind(app, checkout)).changed).toBe(false);
      expect((await resolve(app)).path).toBe(checkout);
      // Removing the link does not break a binding that never stored it.
      fs.unlinkSync(link);
      expect((await resolve(app)).path).toBe(checkout);
    });

    symlinkIt('--store from inside a checkout reached through a symlink', async () => {
      await register({ 'team-specs': { root: await storeCheckout('registered') } });
      const checkout = await storeCheckout('a');
      const link = path.join(tempDir, 'checkout-link');
      fs.symlinkSync(checkout, link, 'dir');
      expect((await resolve(path.join(link, 'openspec'), 'team-specs')).path).toBe(checkout);
    });
  });
});
