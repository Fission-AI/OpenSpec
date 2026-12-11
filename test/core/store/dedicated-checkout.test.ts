import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resolveOpenSpecRoot, RootSelectionError } from '../../../src/core/root-selection.js';
import { bindStoreCheckout, unbindStoreCheckout } from '../../../src/core/store/bind.js';
import { StoreError } from '../../../src/core/store/errors.js';
import {
  writeStoreMetadataState,
  writeStoreRegistryState,
} from '../../../src/core/store/foundation.js';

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

  async function storeCheckout(name: string, id = 'team-specs'): Promise<string> {
    const root = path.join(tempDir, 'stores', name);
    fs.mkdirSync(path.join(root, 'openspec', 'specs'), { recursive: true });
    fs.mkdirSync(path.join(root, 'openspec', 'changes', 'archive'), { recursive: true });
    fs.writeFileSync(path.join(root, 'openspec', 'config.yaml'), 'schema: spec-driven\n');
    await writeStoreMetadataState(root, { version: 1, id });
    return root;
  }

  async function register(root: string, id = 'team-specs'): Promise<void> {
    await writeStoreRegistryState(
      { version: 1, stores: { [id]: { backend: { type: 'git', local_path: root } } } },
      { globalDataDir }
    );
  }

  function project(name: string, config = 'store:\n  id: team-specs\n  checkout: dedicated\n'): string {
    const root = path.join(tempDir, name);
    fs.mkdirSync(path.join(root, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(root, 'openspec', 'config.yaml'), config);
    return root;
  }

  async function codeOf(run: Promise<unknown>): Promise<string> {
    try {
      await run;
    } catch (error) {
      if (error instanceof RootSelectionError || error instanceof StoreError) {
        return error.diagnostic.code;
      }
      throw error;
    }
    return 'ok';
  }

  const resolve = (startPath: string, store?: string) =>
    resolveOpenSpecRoot({ startPath, globalDataDir, ...(store ? { store } : {}) });
  const bind = (cwd: string, targetPath: string) => bindStoreCheckout({ cwd, targetPath, globalDataDir });

  it('fails without a binding and never falls back to the registered checkout', async () => {
    const registered = await storeCheckout('registered');
    await register(registered);
    const app = project('app');

    const error = await resolve(app).catch((e) => e as RootSelectionError);
    expect(error.diagnostic.code).toBe('store_checkout_unbound');
    expect(error.diagnostic.store).toEqual({
      id: 'team-specs',
      project: app,
      registered_path: registered,
    });
    expect(error.diagnostic.fix).toContain('openspec store bind');
  });

  it('resolves to the bound checkout, one per project directory', async () => {
    await register(await storeCheckout('registered'));
    const a = project('app-a');
    const b = project('app-b');
    const checkoutA = await storeCheckout('a');
    const checkoutB = await storeCheckout('b');

    await bind(a, checkoutA);
    await bind(b, checkoutB);

    expect((await resolve(a)).path).toBe(checkoutA);
    expect((await resolve(b)).path).toBe(checkoutB);
    expect((await resolve(a)).source).toBe('declared');
    expect((await resolve(a)).bindingPath).toBe(
      path.join(a, 'openspec', '.local', 'store-checkout.yaml')
    );
    expect(fs.readFileSync(path.join(a, 'openspec', '.local', '.gitignore'), 'utf-8')).toBe('*\n');
  });

  it('works when the store is not registered on this machine', async () => {
    const app = project('app');
    const checkout = await storeCheckout('only');

    const error = await resolve(app).catch((e) => e as RootSelectionError);
    expect(error.diagnostic.code).toBe('store_checkout_unbound');
    expect(error.diagnostic.store).toEqual({ id: 'team-specs', project: app });

    await bind(app, checkout);
    expect((await resolve(app)).path).toBe(checkout);
  });

  it('refuses to bind the registered checkout', async () => {
    const registered = await storeCheckout('registered');
    await register(registered);
    expect(await codeOf(bind(project('app'), registered))).toBe('store_bind_registered_checkout');
  });

  it('refuses a checkout of another store, a missing path, and a non-dedicated project', async () => {
    const app = project('app');
    expect(await codeOf(bind(app, await storeCheckout('other', 'other-specs')))).toBe(
      'store_bind_not_a_checkout'
    );
    expect(await codeOf(bind(app, path.join(tempDir, 'nope')))).toBe('store_bind_path_missing');
    expect(await codeOf(bind(project('plain', 'store: team-specs\n'), await storeCheckout('x')))).toBe(
      'store_bind_not_dedicated'
    );
  });

  it('rebinding the same path is a no-op and a different path needs unbind', async () => {
    const app = project('app');
    const first = await storeCheckout('first');
    const second = await storeCheckout('second');

    expect((await bind(app, first)).changed).toBe(true);
    expect((await bind(app, first)).changed).toBe(false);
    expect(await codeOf(bind(app, second))).toBe('store_bind_already_bound');

    await unbindStoreCheckout({ cwd: app });
    expect(fs.existsSync(first)).toBe(true);
    expect((await bind(app, second)).changed).toBe(true);
  });

  it('binds from a subfolder into the declaring project root', async () => {
    const app = project('app');
    const sub = path.join(app, 'packages', 'api');
    fs.mkdirSync(sub, { recursive: true });

    const result = await bind(sub, await storeCheckout('a'));
    expect(result.project).toBe(app);
    expect(fs.existsSync(path.join(sub, 'openspec'))).toBe(false);
  });

  it('reports a broken binding as invalid, not as unbound', async () => {
    const app = project('app');
    const checkout = await storeCheckout('a');
    await bind(app, checkout);

    fs.renameSync(checkout, `${checkout}-moved`);
    expect(await codeOf(resolve(app))).toBe('store_checkout_binding_invalid');
    fs.renameSync(`${checkout}-moved`, checkout);

    fs.rmSync(path.join(checkout, '.openspec-store'), { recursive: true });
    expect(await codeOf(resolve(app))).toBe('store_checkout_binding_invalid');
  });

  it('rejects a binding copied into another project directory', async () => {
    const app = project('app');
    await bind(app, await storeCheckout('a'));
    const copy = path.join(tempDir, 'app-copy');
    fs.cpSync(app, copy, { recursive: true });

    expect(await codeOf(resolve(copy))).toBe('store_checkout_binding_invalid');
  });

  it('fails in a nested Git checkout that has no openspec/ of its own', async () => {
    const app = project('app');
    await bind(app, await storeCheckout('a'));
    const nested = path.join(app, '.worktrees', 'old');
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, '.git'), 'gitdir: elsewhere\n');

    expect(await codeOf(resolve(nested))).toBe('store_checkout_project_mismatch');
    expect(await codeOf(resolve(path.join(app, '.worktrees')))).toBe('ok');
  });

  it('--store honors the binding and the enclosing checkout', async () => {
    const registered = await storeCheckout('registered');
    await register(registered);
    const app = project('app');
    const checkout = await storeCheckout('a');

    expect(await codeOf(resolve(app, 'team-specs'))).toBe('store_checkout_unbound');
    await bind(app, checkout);

    expect((await resolve(app, 'team-specs')).path).toBe(checkout);
    expect((await resolve(path.join(checkout, 'openspec'), 'team-specs')).path).toBe(checkout);
    expect((await resolve(tempDir, 'team-specs')).path).toBe(registered);
  });

  it('fails closed on a store map it cannot trust', async () => {
    const bad = [
      'store:\n  id: team-specs\n  checkout: isolated\n',
      'store:\n  checkout: dedicated\n',
      'store:\n  id: team-specs\n  chekout: dedicated\n',
      'store:\n  - team-specs\n',
    ];
    for (const [index, config] of bad.entries()) {
      expect(await codeOf(resolve(project(`bad-${index}`, config)))).toBe('invalid_store_pointer');
    }
  });

  it('lets two project directories share a checkout when bound on purpose', async () => {
    const checkout = await storeCheckout('shared-on-purpose');
    const a = project('app-a');
    const b = project('app-b');
    await bind(a, checkout);
    await bind(b, checkout);
    expect((await resolve(b)).path).toBe(checkout);
    expect(fs.existsSync(path.join(checkout, 'openspec', '.local'))).toBe(false);
  });

  it('leaves shared projects on the registered checkout', async () => {
    const registered = await storeCheckout('registered');
    await register(registered);
    expect((await resolve(project('app', 'store: team-specs\n'))).path).toBe(registered);
    expect(
      (await resolve(project('app2', 'store:\n  id: team-specs\n  checkout: shared\n'))).path
    ).toBe(registered);
  });
});
