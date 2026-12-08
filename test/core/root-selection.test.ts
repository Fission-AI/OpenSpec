import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  resolveOpenSpecRoot,
  RootSelectionError,
} from '../../src/core/root-selection.js';
import {
  writeStoreMetadataState,
  writeStoreRegistryState,
} from '../../src/core/store/foundation.js';
import { saveGlobalConfig } from '../../src/core/global-config.js';
import { envWithoutGitRepoLocation } from '../../src/core/store/git.js';
import { createFakeTool } from '../helpers/fake-tool.js';
import { withPrependedPathEnv } from '../helpers/path-env.js';

describe('resolveOpenSpecRoot', () => {
  let tempDir: string;
  let globalDataDir: string;
  let savedXdgDataHome: string | undefined;
  let savedXdgConfigHome: string | undefined;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-root-selection-'))
    );
    globalDataDir = path.join(tempDir, 'global-data');
    // Backstop: store calls below thread `globalDataDir`, but if a future
    // edit forgets one, the path resolver falls back to XDG_DATA_HOME and
    // then to the real ~/.local/share/openspec. Pin XDG at the temp dir so
    // a missed arg can never pollute the developer's home registry.
    savedXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = path.join(tempDir, 'xdg');
    // Root resolution now reads the global config for `defaultStore`. Pin
    // XDG_CONFIG_HOME at an empty temp dir so tests never see the
    // developer's real ~/.config/openspec/config.json.
    savedXdgConfigHome = process.env.XDG_CONFIG_HOME;
    process.env.XDG_CONFIG_HOME = path.join(tempDir, 'xdg-config');
  });

  afterEach(() => {
    if (savedXdgDataHome === undefined) {
      delete process.env.XDG_DATA_HOME;
    } else {
      process.env.XDG_DATA_HOME = savedXdgDataHome;
    }
    if (savedXdgConfigHome === undefined) {
      delete process.env.XDG_CONFIG_HOME;
    } else {
      process.env.XDG_CONFIG_HOME = savedXdgConfigHome;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function setDefaultStore(id: string): void {
    saveGlobalConfig({ defaultStore: id });
  }

  function mkdir(relativePath: string): string {
    const dir = path.join(tempDir, relativePath);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  function createOpenSpecRoot(rootDir: string): void {
    fs.mkdirSync(path.join(rootDir, 'openspec', 'specs'), { recursive: true });
    fs.mkdirSync(path.join(rootDir, 'openspec', 'changes', 'archive'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'openspec', 'config.yaml'), 'schema: spec-driven\n');
  }

  async function registerStore(
    id: string,
    options: { healthyRoot?: boolean; metadataId?: string | null } = {}
  ): Promise<string> {
    const storeRoot = mkdir(`stores/${id}`);
    if (options.healthyRoot !== false) {
      createOpenSpecRoot(storeRoot);
    }
    if (options.metadataId !== null) {
      await writeStoreMetadataState(storeRoot, {
        version: 1,
        id: options.metadataId ?? id,
      });
    }

    const existing = fs.existsSync(path.join(globalDataDir, 'stores', 'registry.yaml'));
    const registryStores = existing
      ? (await import('../../src/core/store/foundation.js').then((m) =>
          m.readStoreRegistryState({ globalDataDir })
        ))?.stores ?? {}
      : {};

    await writeStoreRegistryState(
      {
        version: 1,
        stores: {
          ...registryStores,
          [id]: { backend: { type: 'git', local_path: storeRoot } },
        },
      },
      { globalDataDir }
    );

    return storeRoot;
  }

  async function expectRootSelectionError(
    promise: Promise<unknown>,
    code: string
  ): Promise<RootSelectionError> {
    let caught: unknown;
    try {
      await promise;
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(RootSelectionError);
    const error = caught as RootSelectionError;
    expect(error.diagnostic.code).toBe(code);
    return error;
  }

  it('resolves a selected store to its healthy OpenSpec root', async () => {
    const storeRoot = await registerStore('team-context');

    const root = await resolveOpenSpecRoot({ store: 'team-context', globalDataDir });

    expect(root.source).toBe('store');
    expect(root.storeId).toBe('team-context');
    expect(root.path).toBe(storeRoot);
    expect(root.changesDir).toBe(path.join(storeRoot, 'openspec', 'changes'));
    expect(root.specsDir).toBe(path.join(storeRoot, 'openspec', 'specs'));
    expect(root.archiveDir).toBe(path.join(storeRoot, 'openspec', 'changes', 'archive'));
    expect(root.defaultSchema).toBe('spec-driven');
  });

  it('rejects an unknown store id and lists registered ids', async () => {
    await registerStore('team-context');

    const error = await expectRootSelectionError(
      resolveOpenSpecRoot({ store: 'team-contxt', globalDataDir }),
      'unknown_store'
    );
    expect(error.message).toContain("'team-contxt'");
    expect(error.message).toContain('team-context');
  });

  it('rejects --store when no stores are registered without suggesting --store-path', async () => {
    const error = await expectRootSelectionError(
      resolveOpenSpecRoot({ store: 'team-context', globalDataDir }),
      'no_registered_stores'
    );
    expect(error.message).not.toContain('--store-path');
    expect(error.diagnostic.fix).not.toContain('--store-path');
  });

  it('rejects an invalid store id format before registry lookup', async () => {
    // No registry exists at all; format validation must win.
    const error = await expectRootSelectionError(
      resolveOpenSpecRoot({ store: 'Bad/Id', globalDataDir }),
      'invalid_store_id'
    );
    expect(error.message).toContain('Store id');
  });

  it('rejects an unhealthy store root without repairing it', async () => {
    const storeRoot = await registerStore('team-context', { healthyRoot: false });

    const error = await expectRootSelectionError(
      resolveOpenSpecRoot({ store: 'team-context', globalDataDir }),
      'unhealthy_store_root'
    );
    expect(error.diagnostic.fix).toContain('store doctor');
    // No scaffolding or repair happened.
    expect(fs.existsSync(path.join(storeRoot, 'openspec'))).toBe(false);
  });

  it('rejects a store whose metadata id does not match the registry id', async () => {
    await registerStore('team-context', { metadataId: 'other-context' });

    const error = await expectRootSelectionError(
      resolveOpenSpecRoot({ store: 'team-context', globalDataDir }),
      'store_identity_mismatch'
    );
    expect(error.message).toContain('other-context');
    expect(error.diagnostic.fix).toContain('store doctor');
  });

  it('rejects a store with missing identity metadata before root-health checks', async () => {
    // Root is also unhealthy; the identity failure must win.
    await registerStore('team-context', { healthyRoot: false, metadataId: null });

    const error = await expectRootSelectionError(
      resolveOpenSpecRoot({ store: 'team-context', globalDataDir }),
      'store_identity_mismatch'
    );
    expect(error.diagnostic.fix).toContain('store doctor');
  });

  it('rejects --store-path deliberately with register guidance', async () => {
    const error = await expectRootSelectionError(
      resolveOpenSpecRoot({ storePath: '/somewhere', globalDataDir }),
      'store_path_not_supported'
    );
    expect(error.message).toContain('store register');
    expect(error.message).toContain('--store <id>');
  });

  it('resolves the nearest openspec root without --store', async () => {
    const repoRoot = mkdir('app-repo');
    createOpenSpecRoot(repoRoot);
    const nested = mkdir('app-repo/src/deep');

    const root = await resolveOpenSpecRoot({ startPath: nested, globalDataDir });

    expect(root.source).toBe('nearest');
    expect(root.path).toBe(repoRoot);
  });

  it('ignores leftover workspace view state when a nearest root exists', async () => {
    const workspaceDir = mkdir('workspace');
    fs.mkdirSync(path.join(workspaceDir, '.openspec-workspace'), { recursive: true });
    fs.writeFileSync(
      path.join(workspaceDir, '.openspec-workspace', 'view.yaml'),
      'version: 1\nname: platform\ncontext: null\nlinks: {}\n'
    );
    const repoRoot = mkdir('workspace/app-repo');
    createOpenSpecRoot(repoRoot);
    const nested = mkdir('workspace/app-repo/src');

    const root = await resolveOpenSpecRoot({ startPath: nested, globalDataDir });

    expect(root.source).toBe('nearest');
    expect(root.path).toBe(repoRoot);
    expect(root.changesDir).toBe(path.join(repoRoot, 'openspec', 'changes'));
    expect(root.defaultSchema).toBe('spec-driven');
  });

  it('treats workspace state alone as no root at all', async () => {
    const workspaceDir = mkdir('workspace-only');
    fs.mkdirSync(path.join(workspaceDir, '.openspec-workspace'), { recursive: true });
    fs.writeFileSync(
      path.join(workspaceDir, '.openspec-workspace', 'view.yaml'),
      'version: 1\nname: platform\ncontext: null\nlinks: {}\n'
    );

    const root = await resolveOpenSpecRoot({ startPath: workspaceDir, globalDataDir });

    expect(root.source).toBe('implicit');
    expect(root.path).toBe(workspaceDir);
  });

  it('fails with a store-selection hint when no root exists but stores are registered', async () => {
    await registerStore('team-context');
    const appRepo = mkdir('plain-app');

    const error = await expectRootSelectionError(
      resolveOpenSpecRoot({ startPath: appRepo, globalDataDir }),
      'no_root_with_registered_stores'
    );
    expect(error.message).toContain('team-context');
    expect(error.message).toContain('--store <id>');
    expect(error.message).toContain('openspec init');
    // No scaffolding happened.
    expect(fs.existsSync(path.join(appRepo, 'openspec'))).toBe(false);
  });

  it('allows an implicit root only when requested', async () => {
    const appRepo = mkdir('implicit-app');

    const implicitRoot = await resolveOpenSpecRoot({ startPath: appRepo, globalDataDir });
    expect(implicitRoot.source).toBe('implicit');
    expect(implicitRoot.path).toBe(appRepo);

    await expectRootSelectionError(
      resolveOpenSpecRoot({ startPath: appRepo, globalDataDir, allowImplicitRoot: false }),
      'no_openspec_root'
    );
  });

  it('prefers the selected store over a nearby root and leftover workspace state', async () => {
    const storeRoot = await registerStore('team-context');
    const repoRoot = mkdir('local-repo');
    createOpenSpecRoot(repoRoot);
    fs.mkdirSync(path.join(repoRoot, '.openspec-workspace'), { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, '.openspec-workspace', 'view.yaml'),
      'version: 1\nname: platform\ncontext: null\nlinks: {}\n'
    );

    const root = await resolveOpenSpecRoot({
      store: 'team-context',
      startPath: repoRoot,
      globalDataDir,
    });

    expect(root.source).toBe('store');
    expect(root.path).toBe(storeRoot);
  });

  describe('declared store fallback (3.2)', () => {
    function createPointerDir(relativePath: string, configBody: string): string {
      const dir = mkdir(relativePath);
      fs.mkdirSync(path.join(dir, 'openspec'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'openspec', 'config.yaml'), configBody);
      return dir;
    }

    it('resolves a config-only pointer to the declared store', async () => {
      const storeRoot = await registerStore('team-context');
      const pointerDir = createPointerDir('app-repo', 'store: team-context\n');

      const root = await resolveOpenSpecRoot({ startPath: pointerDir, globalDataDir });

      expect(root.source).toBe('declared');
      expect(root.storeId).toBe('team-context');
      expect(root.path).toBe(storeRoot);
      // The pointer dir is untouched.
      expect(fs.existsSync(path.join(pointerDir, 'openspec', 'specs'))).toBe(false);
      expect(fs.existsSync(path.join(pointerDir, 'openspec', 'changes'))).toBe(false);
    });

    it('lets explicit --store beat the pointer with source store', async () => {
      await registerStore('team-context');
      const otherRoot = await registerStore('other-context');
      const pointerDir = createPointerDir('app-repo', 'store: team-context\n');

      const root = await resolveOpenSpecRoot({
        startPath: pointerDir,
        store: 'other-context',
        globalDataDir,
      });

      expect(root.source).toBe('store');
      expect(root.path).toBe(otherRoot);
    });

    it('never overrides a real root and warns once about the ignored pointer', async () => {
      await registerStore('team-context');
      const repo = mkdir('real-repo');
      createOpenSpecRoot(repo);
      fs.writeFileSync(
        path.join(repo, 'openspec', 'config.yaml'),
        'schema: spec-driven\nstore: team-context\n'
      );

      const warnings: string[] = [];
      const original = console.error;
      console.error = (message: string) => warnings.push(String(message));
      try {
        const root = await resolveOpenSpecRoot({ startPath: repo, globalDataDir });
        expect(root.source).toBe('nearest');
        expect(root.path).toBe(repo);
        expect(root.storeId).toBeUndefined();
      } finally {
        console.error = original;
      }

      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("declares store 'team-context'");
      expect(warnings[0]).toContain('the declaration is ignored');
    });

    it('keeps config-only directories without a pointer as plain roots', async () => {
      await registerStore('team-context');
      const dir = createPointerDir('plain-config-only', 'schema: spec-driven\n');

      const warnings: string[] = [];
      const original = console.error;
      console.error = (message: string) => warnings.push(String(message));
      try {
        const root = await resolveOpenSpecRoot({ startPath: dir, globalDataDir });
        expect(root.source).toBe('nearest');
        expect(root.path).toBe(dir);
      } finally {
        console.error = original;
      }
      expect(warnings).toEqual([]);
    });

    it('errors on malformed pointers instead of falling through to local writes', async () => {
      const nonString = createPointerDir('bad-type', 'store: [a, b]\n');
      const error = await expectRootSelectionError(
        resolveOpenSpecRoot({ startPath: nonString, globalDataDir }),
        'invalid_store_pointer'
      );
      expect(error.message).toContain(path.join(nonString, 'openspec', 'config.yaml'));
      expect(error.message).toContain('the store key must be a single store id string');
      expect(fs.existsSync(path.join(nonString, 'openspec', 'changes'))).toBe(false);

      const unparseable = createPointerDir('bad-yaml', 'store: [unclosed');
      const yamlError = await expectRootSelectionError(
        resolveOpenSpecRoot({ startPath: unparseable, globalDataDir }),
        'invalid_store_pointer'
      );
      // The unparseable case names the real problem, not a phantom key.
      expect(yamlError.message).toContain('could not be read as YAML');
      expect(yamlError.diagnostic.fix).toContain('Fix the YAML syntax');

      // A config that parses to a non-mapping scalar has no pointer at
      // all: plain root, no error (readProjectConfig owns that warning).
      const scalar = createPointerDir('scalar-config', 'just a string');
      const scalarRoot = await resolveOpenSpecRoot({ startPath: scalar, globalDataDir });
      expect(scalarRoot.source).toBe('nearest');
    });

    it('treats empty and comments-only configs as plain roots, not malformed pointers', async () => {
      // The documented conversion path comments the line out; that must
      // not strand every command behind invalid_store_pointer.
      const empty = createPointerDir('empty-config', '');
      const emptyRoot = await resolveOpenSpecRoot({ startPath: empty, globalDataDir });
      expect(emptyRoot.source).toBe('nearest');
      expect(emptyRoot.path).toBe(empty);

      const commented = createPointerDir('commented-config', '# store: team-context\n');
      const commentedRoot = await resolveOpenSpecRoot({ startPath: commented, globalDataDir });
      expect(commentedRoot.source).toBe('nearest');
      expect(commentedRoot.path).toBe(commented);
    });

    it('prefixes every taxonomy error with the declaration origin, fix unprefixed', async () => {
      const cases: Array<[string, string, () => Promise<unknown>]> = [];

      const unknownDir = createPointerDir('unknown-pointer', 'store: ghost-context\n');
      await registerStore('team-context');
      cases.push([
        'unknown_store',
        path.join(unknownDir, 'openspec', 'config.yaml'),
        () => resolveOpenSpecRoot({ startPath: unknownDir, globalDataDir }),
      ]);

      const invalidDir = createPointerDir('invalid-pointer', 'store: "BAD ID"\n');
      cases.push([
        'invalid_store_id',
        path.join(invalidDir, 'openspec', 'config.yaml'),
        () => resolveOpenSpecRoot({ startPath: invalidDir, globalDataDir }),
      ]);

      await registerStore('hollow-context', { healthyRoot: false });
      const unhealthyDir = createPointerDir('unhealthy-pointer', 'store: hollow-context\n');
      cases.push([
        'unhealthy_store_root',
        path.join(unhealthyDir, 'openspec', 'config.yaml'),
        () => resolveOpenSpecRoot({ startPath: unhealthyDir, globalDataDir }),
      ]);

      await registerStore('mismatched-context', { metadataId: 'someone-else' });
      const mismatchDir = createPointerDir('mismatch-pointer', 'store: mismatched-context\n');
      cases.push([
        'store_identity_mismatch',
        path.join(mismatchDir, 'openspec', 'config.yaml'),
        () => resolveOpenSpecRoot({ startPath: mismatchDir, globalDataDir }),
      ]);

      for (const [code, origin, run] of cases) {
        const error = await expectRootSelectionError(run(), code);
        expect(error.message).toContain(`Declared in ${origin}: `);
        expect(error.diagnostic.fix).not.toContain('Declared in');
      }
    });

    it('prefixes no_registered_stores when nothing is registered', async () => {
      const pointerDir = createPointerDir('lonely-pointer', 'store: team-context\n');

      const error = await expectRootSelectionError(
        resolveOpenSpecRoot({ startPath: pointerDir, globalDataDir }),
        'no_registered_stores'
      );
      expect(error.message).toContain('Declared in ');
    });

    it('resolves one hop only - a store with its own pointer is the destination', async () => {
      const storeRoot = await registerStore('team-context');
      fs.writeFileSync(
        path.join(storeRoot, 'openspec', 'config.yaml'),
        'schema: spec-driven\nstore: somewhere-else\n'
      );
      const pointerDir = createPointerDir('app-repo', 'store: team-context\n');

      const warnings: string[] = [];
      const original = console.error;
      console.error = (message: string) => warnings.push(String(message));
      try {
        const root = await resolveOpenSpecRoot({ startPath: pointerDir, globalDataDir });
        expect(root.path).toBe(storeRoot);
        expect(root.storeId).toBe('team-context');
      } finally {
        console.error = original;
      }
    });

    it('names a .yml origin when that file was read', async () => {
      const dir = mkdir('yml-pointer');
      fs.mkdirSync(path.join(dir, 'openspec'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'openspec', 'config.yml'), 'store: ghost\n');

      const error = await expectRootSelectionError(
        resolveOpenSpecRoot({ startPath: dir, globalDataDir }),
        'no_registered_stores'
      );
      expect(error.message).toContain(path.join(dir, 'openspec', 'config.yml'));
    });

    // The generated workflows' project check (#1645) reads `root: null` as
    // "never initialized" unless the status message starts with a prefix it
    // names. Every failure of a project's own `store:` declaration must carry
    // one of those prefixes, or the guard drops OpenSpec (or offers `openspec
    // init`) in a project that already uses it. A stale global defaultStore in
    // an unrelated repository must carry neither.
    it('starts every declaration failure with a prefix the project check names', async () => {
      const { PROJECT_ROOT_GUARD, ROUTER_PROJECT_ROOT_GUARD } = await import(
        '../../src/core/templates/workflows/project-root.js'
      );
      const prefixes = ['Declared in ', 'Invalid store declaration in '];
      for (const prefix of prefixes) {
        expect(PROJECT_ROOT_GUARD).toContain(`\`${prefix.trim()}\``);
        expect(ROUTER_PROJECT_ROOT_GUARD).toContain(`\`${prefix.trim()}\``);
      }
      const namedByGuard = (message: string) =>
        prefixes.some((prefix) => message.startsWith(prefix));

      const failures = [
        createPointerDir('guard-unregistered', 'store: ghost\n'),
        createPointerDir('guard-bad-type', 'store: [a, b]\n'),
        createPointerDir('guard-bad-yaml', 'store: [unclosed'),
        createPointerDir('guard-bad-id', 'store: "BAD ID"\n'),
      ];
      for (const dir of failures) {
        const error = await resolveOpenSpecRoot({ startPath: dir, globalDataDir }).catch(
          (caught: unknown) => caught
        );
        expect(error, dir).toBeInstanceOf(RootSelectionError);
        expect(namedByGuard((error as RootSelectionError).message), dir).toBe(true);
      }

      setDefaultStore('ghost-plans');
      const stale = await resolveOpenSpecRoot({
        startPath: mkdir('guard-unrelated-repo'),
        globalDataDir,
      }).catch((caught: unknown) => caught);
      expect(stale).toBeInstanceOf(RootSelectionError);
      expect((stale as RootSelectionError).diagnostic.code).toBe('no_registered_stores');
      expect(namedByGuard((stale as RootSelectionError).message)).toBe(false);

      // Same edge case with other stores registered: both a project's missing
      // declared store and a stale global defaultStore in an unrelated repo
      // report `unknown_store`, and only the declared store matches the guard.
      await registerStore('other-store');
      const declaredUnknown = await resolveOpenSpecRoot({
        startPath: failures[0],
        globalDataDir,
      }).catch((caught: unknown) => caught);
      expect(declaredUnknown).toBeInstanceOf(RootSelectionError);
      expect((declaredUnknown as RootSelectionError).diagnostic.code).toBe('unknown_store');
      expect(namedByGuard((declaredUnknown as RootSelectionError).message)).toBe(true);

      const staleUnknown = await resolveOpenSpecRoot({
        startPath: mkdir('guard-unrelated-repo-with-stores'),
        globalDataDir,
      }).catch((caught: unknown) => caught);
      expect(staleUnknown).toBeInstanceOf(RootSelectionError);
      expect((staleUnknown as RootSelectionError).diagnostic.code).toBe('unknown_store');
      expect(namedByGuard((staleUnknown as RootSelectionError).message)).toBe(false);
    });
  });

  it('skips openspec/ directories that are neither planning-shaped nor configured (the ~/openspec layout)', async () => {
    // The recommended store layout: $HOME/openspec/<store>. $HOME must
    // NOT become a nearest root for everything under the home tree.
    await registerStore('team-context');
    const fakeHome = path.join(tempDir, 'fake-home');
    fs.mkdirSync(path.join(fakeHome, 'openspec', 'team-context'), { recursive: true });
    const scratch = path.join(fakeHome, 'projects', 'scratch');
    fs.mkdirSync(scratch, { recursive: true });

    // No qualifying root anywhere: the registered-store hint fires (the
    // exact guidance the phantom $HOME root used to shadow). The
    // isolated globalDataDir keeps this off the machine's real registry.
    await expect(
      resolveOpenSpecRoot({ startPath: scratch, globalDataDir })
    ).rejects.toMatchObject({
      diagnostic: expect.objectContaining({ code: 'no_root_with_registered_stores' }),
    });
  });

  describe('global defaultStore fallback (#1359)', () => {
    it('resolves the global defaultStore when no local root or pointer exists', async () => {
      const storeRoot = await registerStore('team-plans');
      setDefaultStore('team-plans');
      const scratch = mkdir('no-root-here');

      const root = await resolveOpenSpecRoot({ startPath: scratch, globalDataDir });

      expect(root.source).toBe('global_default');
      expect(root.storeId).toBe('team-plans');
      expect(root.path).toBe(storeRoot);
    });

    it('lets a nearest local root win over the global default', async () => {
      await registerStore('team-plans');
      setDefaultStore('team-plans');
      const localRoot = mkdir('app');
      createOpenSpecRoot(localRoot);
      const nested = path.join(localRoot, 'src');
      fs.mkdirSync(nested, { recursive: true });

      const root = await resolveOpenSpecRoot({ startPath: nested, globalDataDir });

      expect(root.source).toBe('nearest');
      expect(root.path).toBe(localRoot);
      expect(root.storeId).toBeUndefined();
    });

    it('lets a project-level store pointer win over the global default', async () => {
      const pointed = await registerStore('team-plans');
      await registerStore('other-plans');
      setDefaultStore('other-plans');
      const pointerDir = mkdir('app-repo');
      fs.mkdirSync(path.join(pointerDir, 'openspec'), { recursive: true });
      fs.writeFileSync(
        path.join(pointerDir, 'openspec', 'config.yaml'),
        'store: team-plans\n'
      );

      const root = await resolveOpenSpecRoot({ startPath: pointerDir, globalDataDir });

      expect(root.source).toBe('declared');
      expect(root.storeId).toBe('team-plans');
      expect(root.path).toBe(pointed);
    });

    it('lets explicit --store win over the global default', async () => {
      const chosen = await registerStore('team-plans');
      await registerStore('other-plans');
      setDefaultStore('other-plans');
      const scratch = mkdir('no-root-here');

      const root = await resolveOpenSpecRoot({
        startPath: scratch,
        store: 'team-plans',
        globalDataDir,
      });

      expect(root.source).toBe('store');
      expect(root.storeId).toBe('team-plans');
      expect(root.path).toBe(chosen);
    });

    it('degrades a stale defaultStore to an error that names how to clear it', async () => {
      await registerStore('team-plans');
      setDefaultStore('ghost-plans');
      const scratch = mkdir('no-root-here');

      const error = await expectRootSelectionError(
        resolveOpenSpecRoot({ startPath: scratch, globalDataDir }),
        'unknown_store'
      );
      expect(error.message).toContain("Global defaultStore 'ghost-plans'");
      expect(error.diagnostic.fix).toContain('openspec config unset defaultStore');
    });

    it('falls through to the registered-store hint when no default is set', async () => {
      await registerStore('team-plans');
      const scratch = mkdir('no-root-here');

      await expectRootSelectionError(
        resolveOpenSpecRoot({ startPath: scratch, globalDataDir }),
        'no_root_with_registered_stores'
      );
    });
  });

  // A repo-name match is only a suggestion (#2076): a basename is not enough
  // authority to redirect writes, since company-a/api and company-b/api both
  // match a store called `api`.
  describe('git remote store suggestion', () => {
    /** Create a temporary git repo with an origin remote, isolated from any caller git env. */
    function initGitRepoWithRemote(relativePath: string, originUrl: string | null): string {
      const repoRoot = mkdir(relativePath);
      // A caller-set GIT_DIR / GIT_WORK_TREE would make `git init` and
      // `git remote` act on the wrong repository. Strip git location vars.
      const cleanEnv = envWithoutGitRepoLocation();
      execFileSync('git', ['init', '-q'], { cwd: repoRoot, env: cleanEnv });
      if (originUrl !== null) {
        execFileSync('git', ['remote', 'add', 'origin', originUrl], { cwd: repoRoot, env: cleanEnv });
      }
      return repoRoot;
    }

    /** Run `fn` with `process.env[key]` set to `value`, restoring it afterwards. */
    async function withEnv<T>(key: string, value: string, fn: () => Promise<T>): Promise<T> {
      const saved = process.env[key];
      process.env[key] = value;
      try {
        return await fn();
      } finally {
        if (saved === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = saved;
        }
      }
    }

    // resolveStoreRoot canonicalizes; compare identities through realpath so a
    // filesystem alias in the temp path cannot fail an otherwise-correct match.
    /** Assert a resolved root points at the given store, comparing canonical paths. */
    function expectStoreRoot(root: { path: string; storeId?: string }, storeRoot: string, id: string): void {
      expect(root.storeId).toBe(id);
      expect(fs.realpathSync.native(root.path)).toBe(fs.realpathSync.native(storeRoot));
    }

    /** The no-root error, which is where a matching store is suggested. */
    async function noRootError(startPath: string): Promise<RootSelectionError> {
      return expectRootSelectionError(
        resolveOpenSpecRoot({ startPath, globalDataDir }),
        'no_root_with_registered_stores'
      );
    }

    /** Assert the error suggests `id` through both --store and the config pointer. */
    function expectSuggests(error: RootSelectionError, id: string): void {
      expect(error.message).toContain(`matches the registered store "${id}"`);
      expect(error.message).toContain(`--store ${id}`);
      expect(error.message).toContain(`"store: ${id}" to openspec/config.yaml`);
      expect(error.diagnostic.fix).toContain(`--store ${id}`);
    }

    it('suggests, and does not select, a store whose id matches the repo name from origin', async () => {
      await registerStore('my-project');
      const repo = initGitRepoWithRemote(
        'code/my-project',
        'https://github.com/team/my-project.git'
      );

      expectSuggests(await noRootError(repo), 'my-project');
    });

    it('never overrides defaultStore, for either of two orgs sharing a repo name', async () => {
      const intendedRoot = await registerStore('intended-store');
      await registerStore('api');
      setDefaultStore('intended-store');
      const repoA = initGitRepoWithRemote('code/a/api', 'https://github.com/company-a/api.git');
      const repoB = initGitRepoWithRemote('code/b/api', 'https://github.com/company-b/api.git');

      for (const startPath of [repoA, repoB]) {
        const root = await resolveOpenSpecRoot({ startPath, globalDataDir });
        expect(root.source).toBe('global_default');
        expectStoreRoot(root, intendedRoot, 'intended-store');
      }
    });

    it('selects the suggested store once the config pointer it names is added', async () => {
      const storeRoot = await registerStore('my-project');
      const repo = initGitRepoWithRemote(
        'code/my-project',
        'https://github.com/team/my-project.git'
      );
      fs.mkdirSync(path.join(repo, 'openspec'), { recursive: true });
      fs.writeFileSync(path.join(repo, 'openspec', 'config.yaml'), 'store: my-project\n');

      const root = await resolveOpenSpecRoot({ startPath: repo, globalDataDir });

      expect(root.source).toBe('declared');
      expectStoreRoot(root, storeRoot, 'my-project');
    });

    it('suggests from a file entry path, not just a directory', async () => {
      await registerStore('my-project');
      const repo = initGitRepoWithRemote(
        'code/my-project',
        'git@github.com:team/my-project.git'
      );
      const nestedFile = path.join(repo, 'src', 'index.ts');
      fs.mkdirSync(path.dirname(nestedFile), { recursive: true });
      fs.writeFileSync(nestedFile, 'x');

      expectSuggests(await noRootError(nestedFile), 'my-project');
    });

    it('normalizes a non-kebab repo name to the kebab store id', async () => {
      await registerStore('my-project');
      const repo = initGitRepoWithRemote(
        'code/MyProject',
        'https://github.com/team/MyProject.git'
      );

      expectSuggests(await noRootError(repo), 'my-project');
    });

    it('keeps the plain registered-stores error when no store matches the repo name', async () => {
      await registerStore('other-project');
      const repo = initGitRepoWithRemote(
        'code/my-project',
        'https://github.com/team/my-project.git'
      );

      const error = await noRootError(repo);

      expect(error.message).toContain('Registered stores: other-project');
      expect(error.message).not.toContain('matches the registered store');
    });

    it('falls through quietly for a repo with no origin and for a non-repo directory', async () => {
      await registerStore('my-project');
      const noOrigin = initGitRepoWithRemote('code/my-project', null);
      const notARepo = mkdir('plain/my-project');
      const stderrWrite = vi.spyOn(process.stderr, 'write');
      const emitWarning = vi.spyOn(process, 'emitWarning');

      try {
        for (const startPath of [noOrigin, notARepo]) {
          const error = await noRootError(startPath);
          expect(error.message).not.toContain('matches the registered store');
        }
        expect(stderrWrite).not.toHaveBeenCalled();
        expect(emitWarning).not.toHaveBeenCalled();
      } finally {
        stderrWrite.mockRestore();
        emitWarning.mockRestore();
      }
    });

    it('reads the origin of the start path even when GIT_DIR names another repo', async () => {
      await registerStore('my-project');
      await registerStore('other-project');
      const repo = initGitRepoWithRemote(
        'code/my-project',
        'https://github.com/team/my-project.git'
      );
      const other = initGitRepoWithRemote(
        'code/other-project',
        'https://github.com/team/other-project.git'
      );

      // Git sets GIT_DIR for hooks, so a CLI run from another repo's hook
      // inherits it. It must not redirect the probe away from startPath.
      const error = await withEnv('GIT_DIR', path.join(other, '.git'), () => noRootError(repo));

      expectSuggests(error, 'my-project');
    });

    // The fake git is a POSIX shell shim; execFile cannot run a .cmd on Windows.
    it.skipIf(process.platform === 'win32')(
      'does not spawn git when no stores are registered',
      async () => {
        const repo = initGitRepoWithRemote(
          'code/my-project',
          'https://github.com/team/my-project.git'
        );
        const fakeGit = createFakeTool(tempDir, 'git');
        const fakePath = withPrependedPathEnv(process.env, fakeGit.binDir).PATH ?? '';

        const root = await withEnv('PATH', fakePath, () =>
          resolveOpenSpecRoot({ startPath: repo, globalDataDir })
        );

        expect(root.source).toBe('implicit');
        expect(fs.existsSync(fakeGit.logPath)).toBe(false);
      }
    );

    it.skipIf(process.platform === 'win32')(
      'does not spawn git when defaultStore already selects a root',
      async () => {
        await registerStore('intended-store');
        await registerStore('my-project');
        setDefaultStore('intended-store');
        const repo = initGitRepoWithRemote(
          'code/my-project',
          'https://github.com/team/my-project.git'
        );
        const fakeGit = createFakeTool(tempDir, 'git');
        const fakePath = withPrependedPathEnv(process.env, fakeGit.binDir).PATH ?? '';

        const root = await withEnv('PATH', fakePath, () =>
          resolveOpenSpecRoot({ startPath: repo, globalDataDir })
        );

        expect(root.source).toBe('global_default');
        expect(fs.existsSync(fakeGit.logPath)).toBe(false);
      }
    );
  });

  describe('--root, .git boundary guard, and structured resolution metadata (#2364)', () => {
    it('stops upward root discovery at a .git file boundary (nested tool worktree)', async () => {
      const parentRepo = mkdir('parent-repo');
      createOpenSpecRoot(parentRepo);
      const nestedWorktree = mkdir('parent-repo/.claude/worktrees/feature-a');
      fs.writeFileSync(path.join(nestedWorktree, '.git'), 'gitdir: ../../.git/worktrees/feature-a\n');
      const nestedSubdir = mkdir('parent-repo/.claude/worktrees/feature-a/src/app');

      const error = await expectRootSelectionError(
        resolveOpenSpecRoot({
          startPath: nestedSubdir,
          allowImplicitRoot: false,
          globalDataDir,
        }),
        'no_openspec_root'
      );
      expect(error.resolution).toEqual({ state: 'unconfigured', origin: 'none' });
    });

    it('still resolves a repo root openspec/ when .git is at the same directory', async () => {
      const repo = mkdir('monorepo');
      fs.mkdirSync(path.join(repo, '.git'));
      createOpenSpecRoot(repo);
      const nestedPkg = mkdir('monorepo/packages/web/src');

      const root = await resolveOpenSpecRoot({ startPath: nestedPkg, globalDataDir });
      expect(root.source).toBe('nearest');
      expect(root.path).toBe(repo);
    });

    it('resolves an unregistered directory directly via --root without spawning git', async () => {
      const externalRoot = mkdir('standalone-plans');
      createOpenSpecRoot(externalRoot);

      const root = await resolveOpenSpecRoot({ root: externalRoot, globalDataDir });
      expect(root.source).toBe('root');
      expect(root.path).toBe(externalRoot);
      expect(root.storeId).toBeUndefined();
    });

    it('fails closed on --root errors without silently redirecting config-only pointer repos', async () => {
      const storeRoot = await registerStore('team-plans');
      const pointerRepo = mkdir('pointer-app');
      fs.mkdirSync(path.join(pointerRepo, 'openspec'), { recursive: true });
      fs.writeFileSync(path.join(pointerRepo, 'openspec', 'config.yaml'), 'store: team-plans\n');

      const pointerErr = await expectRootSelectionError(
        resolveOpenSpecRoot({ root: pointerRepo, globalDataDir }),
        'root_is_store_pointer'
      );
      expect(pointerErr.resolution).toEqual({ state: 'broken', origin: 'root' });
      expect(pointerErr.diagnostic.fix).toContain('--store team-plans');

      const conflictErr = await expectRootSelectionError(
        resolveOpenSpecRoot({ root: storeRoot, store: 'team-plans', globalDataDir }),
        'conflicting_root_selectors'
      );
      expect(conflictErr.resolution).toEqual({ state: 'broken', origin: 'root' });

      const missingErr = await expectRootSelectionError(
        resolveOpenSpecRoot({ root: path.join(tempDir, 'does-not-exist'), globalDataDir }),
        'root_not_found'
      );
      expect(missingErr.resolution).toEqual({ state: 'broken', origin: 'root' });

      const emptyDir = mkdir('not-openspec');
      const unhealthyErr = await expectRootSelectionError(
        resolveOpenSpecRoot({ root: emptyDir, globalDataDir }),
        'unhealthy_openspec_root'
      );
      expect(unhealthyErr.resolution).toEqual({ state: 'broken', origin: 'root' });
    });

    it('distinguishes unconfigured, declared, global_default, and store failures (#2364)', async () => {
      const bareRepo = mkdir('bare-repo');

      // Unconfigured project with no stores
      const unconfigured = await expectRootSelectionError(
        resolveOpenSpecRoot({ startPath: bareRepo, allowImplicitRoot: false, globalDataDir }),
        'no_openspec_root'
      );
      expect(unconfigured.resolution).toEqual({ state: 'unconfigured', origin: 'none' });

      // Broken project pointer when no stores are registered -> broken + declared
      const declaredRepo = mkdir('declared-repo');
      fs.mkdirSync(path.join(declaredRepo, 'openspec'), { recursive: true });
      fs.writeFileSync(path.join(declaredRepo, 'openspec', 'config.yaml'), 'store: missing-team\n');
      const declaredErr = await expectRootSelectionError(
        resolveOpenSpecRoot({ startPath: declaredRepo, allowImplicitRoot: false, globalDataDir }),
        'no_registered_stores'
      );
      expect(declaredErr.resolution).toEqual({ state: 'broken', origin: 'declared' });

      // Malformed project pointer -> broken + declared
      const malformedRepo = mkdir('malformed-repo');
      fs.mkdirSync(path.join(malformedRepo, 'openspec'), { recursive: true });
      fs.writeFileSync(path.join(malformedRepo, 'openspec', 'config.yaml'), 'store: [1, 2]\n');
      const malformedErr = await expectRootSelectionError(
        resolveOpenSpecRoot({ startPath: malformedRepo, allowImplicitRoot: false, globalDataDir }),
        'invalid_store_pointer'
      );
      expect(malformedErr.resolution).toEqual({ state: 'broken', origin: 'declared' });

      // Broken global defaultStore in an unrelated repo -> broken + global_default
      setDefaultStore('stale-default');
      const defaultErr = await expectRootSelectionError(
        resolveOpenSpecRoot({ startPath: bareRepo, allowImplicitRoot: false, globalDataDir }),
        'no_registered_stores'
      );
      expect(defaultErr.resolution).toEqual({ state: 'broken', origin: 'global_default' });

      // Explicit --store failure -> broken + store
      const explicitStoreErr = await expectRootSelectionError(
        resolveOpenSpecRoot({ store: 'missing-explicit', globalDataDir }),
        'no_registered_stores'
      );
      expect(explicitStoreErr.resolution).toEqual({ state: 'broken', origin: 'store' });
    });
  });

});
