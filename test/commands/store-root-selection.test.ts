import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  getGlobalDataDir,
  registerStore,
} from '../../src/core/index.js';
import { writeStoreMetadataState } from '../../src/core/store/foundation.js';
import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import { cleanupTempPath } from '../helpers/temp-cleanup.js';
import { writeSpec } from '../helpers/openspec-fixtures.js';

const VALID_DELTA_SPEC = `## ADDED Requirements

### Requirement: Billing SHALL work
The system SHALL create bills.

#### Scenario: Creates bills
- **WHEN** a billing period ends
- **THEN** a bill is created
`;

const INVALID_DELTA_SPEC = `## ADDED Requirements

### Requirement: Billing SHALL work
The system SHALL create bills.
`;

// Targets a spec that does not exist yet: REMOVED deltas are ignored with a
// human-mode warning, which must never leak into JSON stdout.
const REMOVED_ONLY_DELTA_SPEC = `## REMOVED Requirements

### Requirement: Old billing SHALL go away
`;

// MODIFIED deltas against a spec that does not exist make buildUpdatedSpec
// throw during the prepare pass.
const MODIFIED_ONLY_DELTA_SPEC = `## MODIFIED Requirements

### Requirement: Billing SHALL work
The system SHALL create bills differently.

#### Scenario: Creates bills
- **WHEN** a billing period ends
- **THEN** a bill is created
`;

describe('store root selection for normal commands', { timeout: 30_000 }, () => {
  let tempDir: string;
  let appRepo: string;
  let storeRoot: string;
  let globalDataDir: string;
  let env: NodeJS.ProcessEnv;

  beforeEach(async () => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-store-root-selection-'))
    );
    env = {
      XDG_DATA_HOME: path.join(tempDir, 'data'),
      XDG_CONFIG_HOME: path.join(tempDir, 'config'),
      OPEN_SPEC_INTERACTIVE: '0',
      OPENSPEC_TELEMETRY: '0',
    };
    globalDataDir = getGlobalDataDir({ env });
    appRepo = path.join(tempDir, 'app-repo');
    fs.mkdirSync(appRepo, { recursive: true });
    storeRoot = await registerStoreFixture('team-context');
  });

  afterEach(() => {
    cleanupTempPath(tempDir);
  });

  function createOpenSpecRoot(rootDir: string): void {
    fs.mkdirSync(path.join(rootDir, 'openspec', 'specs'), { recursive: true });
    fs.mkdirSync(path.join(rootDir, 'openspec', 'changes', 'archive'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'openspec', 'config.yaml'), 'schema: spec-driven\n');
  }

  async function registerStoreFixture(id: string): Promise<string> {
    const root = path.join(tempDir, 'stores', id);
    createOpenSpecRoot(root);
    await registerStore({ id, localPath: root, globalDataDir });
    return fs.realpathSync.native(root);
  }

  function createChange(
    rootDir: string,
    name: string,
    options: { deltaSpec?: string | null; tasksDone?: boolean } = {}
  ): string {
    const changeDir = path.join(rootDir, 'openspec', 'changes', name);
    fs.mkdirSync(changeDir, { recursive: true });
    fs.writeFileSync(
      path.join(changeDir, 'proposal.md'),
      '## Why\nBilling needs work.\n\n## What Changes\n- **billing:** Add billing\n'
    );
    fs.writeFileSync(
      path.join(changeDir, 'tasks.md'),
      options.tasksDone === false ? '- [ ] Task 1\n' : '- [x] Task 1\n'
    );
    if (options.deltaSpec !== null) {
      const specDir = path.join(changeDir, 'specs', 'billing');
      fs.mkdirSync(specDir, { recursive: true });
      fs.writeFileSync(path.join(specDir, 'spec.md'), options.deltaSpec ?? VALID_DELTA_SPEC);
    }
    return changeDir;
  }

  function parseJson(result: RunCLIResult): any {
    try {
      return JSON.parse(result.stdout);
    } catch (error) {
      throw new Error(
        `Could not parse JSON.\nCommand: ${result.command}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}\n${String(error)}`
      );
    }
  }

  function expectNoLocalOpenSpec(): void {
    expect(fs.existsSync(path.join(appRepo, 'openspec'))).toBe(false);
  }

  it('lists descendants without a root even with a stale default store', async () => {
    const child = path.join(appRepo, 'product');
    createOpenSpecRoot(child);
    createChange(child, 'visible');
    const configDir = path.join(tempDir, 'config', 'openspec');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, 'config.json'), JSON.stringify({ defaultStore: 'missing-store' }));
    const result = await runCLI(['list', '--json'], { cwd: appRepo, env });
    expect(result.exitCode).toBe(0);
    expect(parseJson(result).changes.map((item: any) => item.name)).toEqual(['visible']);
    expect(parseJson(result).root.path).toBe(fs.realpathSync.native(child));
  });

  it('scopes explicit stores and product cwd while root listing includes descendants', async () => {
    createOpenSpecRoot(appRepo);
    createChange(appRepo, 'root-only');
    const child = path.join(appRepo, 'product');
    createOpenSpecRoot(child);
    createChange(child, 'child-only');
    createChange(storeRoot, 'store-only');
    const storeChild = path.join(storeRoot, 'unrelated');
    createOpenSpecRoot(storeChild);
    createChange(storeChild, 'not-in-selected-store');
    const all = await runCLI(['list', '--changes', '--json'], { cwd: appRepo, env });
    expect(all.exitCode).toBe(0);
    expect(parseJson(all).changes.map((item: any) => item.name)).toEqual(['root-only', 'child-only']);
    const product = await runCLI(['list', '--json'], { cwd: child, env });
    expect(parseJson(product).changes.map((item: any) => item.name)).toEqual(['child-only']);
    const selected = await runCLI(['list', '--store', 'team-context', '--json'], { cwd: appRepo, env });
    expect(selected.exitCode).toBe(0);
    expect(parseJson(selected).changes.map((item: any) => item.name)).toEqual(['store-only']);
    expect(parseJson(selected).roots).toBeUndefined();
  });

  it.each(['local', 'store', 'declared', 'global_default'] as const)(
    'discovers and reads capabilities in the %s root using the generated guidance (#1689)',
    async (source) => {
      const selectedRoot = source === 'local' ? appRepo : storeRoot;
      const storeArgs = source === 'store' ? ['--store', 'team-context'] : [];
      if (source === 'local' || source === 'store') {
        createOpenSpecRoot(appRepo);
      } else if (source === 'declared') {
        fs.mkdirSync(path.join(appRepo, 'openspec'), { recursive: true });
        fs.writeFileSync(path.join(appRepo, 'openspec', 'config.yaml'), 'store: team-context\n');
      } else {
        const configDir = path.join(tempDir, 'config', 'openspec');
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(path.join(configDir, 'config.json'), JSON.stringify({ defaultStore: 'team-context' }));
      }

      const spec = '# Billing\n\n## Purpose\nBills from the selected root.\n\n## Requirements\n\n### Requirement: Billing\nThe system SHALL bill.\n\n#### Scenario: Bills\n- **WHEN** due\n- **THEN** billed\n';
      writeSpec(selectedRoot, 'billing', spec);
      writeSpec(selectedRoot, 'billing/invoices', spec);
      createChange(selectedRoot, 'billing');
      if (source === 'store') {
        // A missing --store on the read must not silently return local content.
        writeSpec(appRepo, 'billing', spec.replace('SHALL bill', 'SHALL use local billing'));
        writeSpec(appRepo, 'local-only', spec);
      }

      const changes = await runCLI(['list', '--json', ...storeArgs], { cwd: appRepo, env });
      expect(changes.exitCode).toBe(0);
      expect(parseJson(changes).changes.map((change: any) => change.name)).toEqual(['billing']);

      const inventory = await runCLI(['list', '--specs', '--json', ...storeArgs], { cwd: appRepo, env });
      expect(inventory.exitCode).toBe(0);
      const json = parseJson(inventory);
      expect(json.specs).toEqual([
        { id: 'billing', requirementCount: 1 },
        { id: 'billing/invoices', requirementCount: 1 },
      ]);
      expect(json.root).toEqual({
        path: selectedRoot,
        source: source === 'local' ? 'nearest' : source,
        ...(source === 'local' ? {} : { store_id: 'team-context' }),
      });

      for (const { id } of json.specs) {
        const shown = await runCLI(
          ['show', id, '--type', 'spec', '--json', '--no-scenarios', ...storeArgs],
          { cwd: appRepo, env }
        );
        expect(shown.exitCode).toBe(0);
        expect(parseJson(shown)).toMatchObject({
          id,
          overview: 'Bills from the selected root.',
          requirementCount: 1,
          requirements: [{ text: 'The system SHALL bill.', scenarios: [] }],
          root: json.root,
        });

        // The overview omits scenarios; decisions use the complete spec.
        const full = await runCLI(['show', id, '--type', 'spec', ...storeArgs], { cwd: appRepo, env });
        expect(full.exitCode).toBe(0);
        expect(full.stdout.trim()).toBe(spec.trim());
      }
    }
  );

  describe('selecting a registered store by id', () => {
    it('creates a change only in the store and names the root on stderr', async () => {
      const result = await runCLI(['new', 'change', 'add-billing', '--store', 'team-context'], {
        cwd: appRepo,
        env,
      });
      expect(result.exitCode).toBe(0);
      expect(result.stderr).toContain(`Using OpenSpec root: team-context (${storeRoot})`);
      expect(result.stdout).toContain("Created change 'add-billing'");
      expect(result.stdout).toContain(
        path.join(storeRoot, 'openspec', 'changes', 'add-billing')
      );

      expect(
        fs.existsSync(path.join(storeRoot, 'openspec', 'changes', 'add-billing'))
      ).toBe(true);
      expectNoLocalOpenSpec();
    });

    it('includes the shared root block and absolute paths in new change JSON', async () => {
      const result = await runCLI(
        ['new', 'change', 'add-billing', '--store', 'team-context', '--json'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(0);

      const json = parseJson(result);
      expect(json.root).toEqual({
        path: storeRoot,
        source: 'store',
        store_id: 'team-context',
      });
      expect(path.isAbsolute(json.change.path)).toBe(true);
      expect(json.change.path).toBe(
        path.join(storeRoot, 'openspec', 'changes', 'add-billing')
      );
      expectNoLocalOpenSpec();
    });

    it('wins over the nearest local root', async () => {
      const localRepo = path.join(tempDir, 'local-repo');
      createOpenSpecRoot(localRepo);
      createChange(localRepo, 'local-change');
      createChange(storeRoot, 'store-change');

      const result = await runCLI(['list', '--json', '--store', 'team-context'], {
        cwd: localRepo,
        env,
      });
      expect(result.exitCode).toBe(0);

      const json = parseJson(result);
      const names = json.changes.map((change: any) => change.name);
      expect(names).toContain('store-change');
      expect(names).not.toContain('local-change');
      expect(json.root.store_id).toBe('team-context');
    });

    it('lists an empty team store before any changes exist', async () => {
      const blankStoreRoot = path.join(tempDir, 'stores', 'blank-context');
      fs.mkdirSync(path.join(blankStoreRoot, 'openspec'), { recursive: true });
      fs.writeFileSync(
        path.join(blankStoreRoot, 'openspec', 'config.yaml'),
        'schema: spec-driven\n'
      );
      await writeStoreMetadataState(blankStoreRoot, {
        version: 1,
        id: 'blank-context',
      });
      const registered = await runCLI(
        ['store', 'register', blankStoreRoot, '--json'],
        { cwd: appRepo, env }
      );
      expect(registered.exitCode).toBe(0);

      const result = await runCLI(['list', '--json', '--store', 'blank-context'], {
        cwd: appRepo,
        env,
      });
      expect(result.exitCode).toBe(0);
      const json = parseJson(result);
      expect(json.changes).toEqual([]);
      expect(json.root).toEqual({
        path: fs.realpathSync.native(blankStoreRoot),
        source: 'store',
        store_id: 'blank-context',
      });
    });

    it('reads, validates, shows, and reports status in the selected store', async () => {
      createChange(storeRoot, 'store-change');

      const status = await runCLI(
        ['status', '--change', 'store-change', '--store', 'team-context', '--json'],
        { cwd: appRepo, env }
      );
      expect(status.exitCode).toBe(0);
      const statusJson = parseJson(status);
      expect(statusJson.changeName).toBe('store-change');
      expect(statusJson.schemaName).toBe('spec-driven');
      expect(statusJson.root).toEqual({
        path: storeRoot,
        source: 'store',
        store_id: 'team-context',
      });

      // The batch sweep must select the same root and carry the same store
      // context per change as the single-change path above.
      const batch = await runCLI(['status', '--all', '--store', 'team-context', '--json'], {
        cwd: appRepo,
        env,
      });
      expect(batch.exitCode).toBe(0);
      const batchJson = parseJson(batch);
      expect(batchJson.root).toEqual(statusJson.root);
      expect(batchJson.changes.map((change: { changeName: string }) => change.changeName)).toEqual([
        'store-change',
      ]);
      expect(batchJson.changes[0]).toEqual({ ...statusJson, root: undefined });

      const instructions = await runCLI(
        ['instructions', 'design', '--change', 'store-change', '--store', 'team-context', '--json'],
        { cwd: appRepo, env }
      );
      expect(instructions.exitCode).toBe(0);
      const instructionsJson = parseJson(instructions);
      expect(instructionsJson.artifactId).toBe('design');
      expect(instructionsJson.root.store_id).toBe('team-context');
      expect(path.isAbsolute(instructionsJson.changeDir)).toBe(true);
      expect(instructionsJson.changeDir).toContain(storeRoot);

      const show = await runCLI(
        ['show', 'store-change', '--store', 'team-context', '--json'],
        { cwd: appRepo, env }
      );
      expect(show.exitCode).toBe(0);
      const showJson = parseJson(show);
      expect(showJson.id).toBe('store-change');
      expect(showJson.root.store_id).toBe('team-context');

      const validate = await runCLI(
        ['validate', 'store-change', '--store', 'team-context', '--json'],
        { cwd: appRepo, env }
      );
      expect(validate.exitCode).toBe(0);
      const validateJson = parseJson(validate);
      expect(validateJson.items[0]).toMatchObject({ id: 'store-change', valid: true });
      expect(validateJson.root.store_id).toBe('team-context');

      expectNoLocalOpenSpec();
    });

    it('loads apply and archive operation inputs from the selected store root', async () => {
      createChange(storeRoot, 'store-change');
      fs.writeFileSync(
        path.join(storeRoot, 'openspec', 'config.yaml'),
        `schema: spec-driven
context: Store context
operations:
  apply:
    guidance:
      - Store apply guidance
  archive:
    guidance:
      - Store archive guidance
`
      );

      const applyResult = await runCLI(
        ['instructions', 'apply', '--change', 'store-change', '--store', 'team-context', '--json'],
        { cwd: appRepo, env }
      );
      const archiveResult = await runCLI(
        ['instructions', 'archive', '--change', 'store-change', '--store', 'team-context', '--json'],
        { cwd: appRepo, env }
      );

      expect(applyResult.exitCode).toBe(0);
      expect(parseJson(applyResult)).toMatchObject({
        context: 'Store context',
        operationGuidance: ['Store apply guidance'],
        root: { path: storeRoot, store_id: 'team-context' },
      });
      expect(archiveResult.exitCode).toBe(0);
      expect(parseJson(archiveResult)).toMatchObject({
        context: 'Store context',
        operationGuidance: ['Store archive guidance'],
        root: { path: storeRoot, store_id: 'team-context' },
      });
      expectNoLocalOpenSpec();
    });

    it('runs bulk validation against the selected store', async () => {
      createChange(storeRoot, 'store-change');

      const result = await runCLI(['validate', '--all', '--store', 'team-context', '--json'], {
        cwd: appRepo,
        env,
      });
      expect(result.exitCode).toBe(0);
      const json = parseJson(result);
      expect(json.items.map((item: any) => item.id)).toContain('store-change');
      expect(json.root.store_id).toBe('team-context');
    });

    it('archives a change into the store archive with JSON output', async () => {
      createChange(storeRoot, 'store-change');

      const result = await runCLI(
        ['archive', 'store-change', '--store', 'team-context', '--json', '--yes'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(0);
      expect(result.stdout.trim().startsWith('{')).toBe(true);

      const json = parseJson(result);
      expect(json.archive.change).toBe('store-change');
      expect(json.archive.archivedAs).toMatch(/^\d{4}-\d{2}-\d{2}-store-change$/);
      expect(json.archive.path).toBe(
        path.join(storeRoot, 'openspec', 'changes', 'archive', json.archive.archivedAs)
      );
      expect(json.archive.specsUpdated).toBe(true);
      expect(json.root.store_id).toBe('team-context');

      expect(fs.existsSync(json.archive.path)).toBe(true);
      expect(
        fs.existsSync(path.join(storeRoot, 'openspec', 'changes', 'store-change'))
      ).toBe(false);
      expect(
        fs.existsSync(path.join(storeRoot, 'openspec', 'specs', 'billing', 'spec.md'))
      ).toBe(true);
      expectNoLocalOpenSpec();
    });
  });

  describe('human output and stdout purity', () => {
    it('keeps show stdout as the raw markdown payload', async () => {
      createChange(storeRoot, 'store-change');

      const result = await runCLI(['show', 'store-change', '--store', 'team-context'], {
        cwd: appRepo,
        env,
      });
      expect(result.exitCode).toBe(0);
      expect(result.stdout.startsWith('## Why')).toBe(true);
      expect(result.stderr).toContain(`Using OpenSpec root: team-context (${storeRoot})`);
    });

    it('diffs a delta against the selected store\'s main specs', async () => {
      // A same-named capability sits in the cwd repo with different text. If
      // --diff resolved main specs against the cwd instead of the store root,
      // the diff below would be computed from this decoy.
      fs.mkdirSync(path.join(appRepo, 'openspec', 'specs', 'billing'), { recursive: true });
      fs.writeFileSync(
        path.join(appRepo, 'openspec', 'specs', 'billing', 'spec.md'),
        '# billing Specification\n\n## Purpose\nDecoy.\n\n## Requirements\n### Requirement: Billing SHALL work\nThe system SHALL create decoy bills.\n\n#### Scenario: Creates bills\n- **WHEN** a billing period ends\n- **THEN** a decoy bill is created\n'
      );
      fs.mkdirSync(path.join(storeRoot, 'openspec', 'specs', 'billing'), { recursive: true });
      fs.writeFileSync(
        path.join(storeRoot, 'openspec', 'specs', 'billing', 'spec.md'),
        '# billing Specification\n\n## Purpose\nBilling.\n\n## Requirements\n### Requirement: Billing SHALL work\nThe system SHALL create bills.\n\n#### Scenario: Creates bills\n- **WHEN** a billing period ends\n- **THEN** a bill is created\n'
      );
      createChange(storeRoot, 'store-change', {
        deltaSpec: '## MODIFIED Requirements\n\n### Requirement: Billing SHALL work\nThe system SHALL create bills monthly.\n\n#### Scenario: Creates bills\n- **WHEN** a billing period ends\n- **THEN** a bill is created\n',
      });

      const result = await runCLI(
        ['show', 'store-change', '--store', 'team-context', '--diff'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('MODIFIED: Billing SHALL work');
      expect(result.stdout).toContain('-The system SHALL create bills.');
      expect(result.stdout).toContain('+The system SHALL create bills monthly.');
      expect(result.stdout).not.toContain('decoy');
    });

    it('keeps instructions stdout as the artifact payload', async () => {
      createChange(storeRoot, 'store-change');

      const result = await runCLI(
        ['instructions', 'design', '--change', 'store-change', '--store', 'team-context'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(0);
      expect(result.stdout.startsWith('<artifact id="design"')).toBe(true);
      expect(result.stderr).toContain('Using OpenSpec root: team-context');
    });

    it('writes the status banner to stderr in human mode', async () => {
      createChange(storeRoot, 'store-change');

      const result = await runCLI(
        ['status', '--change', 'store-change', '--store', 'team-context'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(0);
      expect(result.stderr).toContain(`Using OpenSpec root: team-context (${storeRoot})`);
      expect(result.stdout).toContain('Change: store-change');
      expect(result.stdout).not.toContain('Using OpenSpec root');
    });
  });

  describe('selector errors', () => {
    it('rejects --store-path with register guidance', async () => {
      const result = await runCLI(['new', 'change', 'nope', '--store-path', '/x'], {
        cwd: appRepo,
        env,
      });
      expect(result.exitCode).toBe(1);
      const output = result.stdout + result.stderr;
      expect(output).toContain('store register');
      expect(output).toContain('--store <id>');
      expectNoLocalOpenSpec();
      expect(fs.existsSync(path.join(storeRoot, 'openspec', 'changes', 'nope'))).toBe(false);
    });

    it('rejects show --store-path despite allowUnknownOption', async () => {
      const result = await runCLI(['show', '--store-path', '/x'], { cwd: appRepo, env });
      expect(result.exitCode).toBe(1);
      const output = result.stdout + result.stderr;
      expect(output).toContain('store register');
    });

    it('reports unknown stores with the same message across commands', async () => {
      const expected =
        "Unknown store 'team-contxt'. Registered stores: team-context.";

      const status = await runCLI(['status', '--store', 'team-contxt'], { cwd: appRepo, env });
      const list = await runCLI(['list', '--store', 'team-contxt'], { cwd: appRepo, env });

      expect(status.exitCode).toBe(1);
      expect(list.exitCode).toBe(1);
      expect(status.stdout + status.stderr).toContain(expected);
      expect(list.stdout + list.stderr).toContain(expected);
    });

    it('rejects an invalid store id format before registry lookup', async () => {
      const result = await runCLI(['list', '--store', 'Bad_Id'], { cwd: appRepo, env });
      expect(result.exitCode).toBe(1);
      expect(result.stdout + result.stderr).toContain('kebab-case');
    });

    it('emits machine-readable resolver failures in JSON mode', async () => {
      const result = await runCLI(['status', '--json', '--store', 'team-contxt'], {
        cwd: appRepo,
        env,
      });
      expect(result.exitCode).toBe(1);
      expect(result.stdout.trim().startsWith('{')).toBe(true);
      const json = parseJson(result);
      expect(json.status[0].code).toBe('unknown_store');
      expect(json.status[0].message).toContain('team-contxt');
    });

    it('reports a corrupt registry as machine-readable JSON, not prose', async () => {
      fs.writeFileSync(
        path.join(globalDataDir, 'stores', 'registry.yaml'),
        '{not yaml: ['
      );

      const result = await runCLI(['status', '--json', '--store', 'team-context'], {
        cwd: appRepo,
        env,
      });
      expect(result.exitCode).toBe(1);
      expect(result.stdout.trim().startsWith('{')).toBe(true);
      const json = parseJson(result);
      expect(json.status[0].severity).toBe('error');
      expect(json.status[0].code).toBe('invalid_store_registry');
    });

    it('fails on an unhealthy store root and points to doctor', async () => {
      const brokenRoot = path.join(tempDir, 'stores', 'broken-context');
      fs.mkdirSync(brokenRoot, { recursive: true });
      await writeStoreMetadataState(brokenRoot, { version: 1, id: 'broken-context' });
      await registerStore({
        id: 'broken-context',
        localPath: brokenRoot,
        globalDataDir,
      });

      const result = await runCLI(['list', '--store', 'broken-context'], {
        cwd: appRepo,
        env,
      });
      expect(result.exitCode).toBe(1);
      expect(result.stdout + result.stderr).toContain('store doctor');
      // No scaffolding or repair happened.
      expect(fs.existsSync(path.join(brokenRoot, 'openspec'))).toBe(false);
    });
  });

  describe('default resolution without --store', () => {
    it('fails with a store hint instead of scaffolding when no root exists', async () => {
      const result = await runCLI(['new', 'change', 'foo'], { cwd: appRepo, env });
      expect(result.exitCode).toBe(1);
      const output = result.stdout + result.stderr;
      expect(output).toContain('team-context');
      expect(output).toContain('--store <id>');
      expect(output).toContain('openspec init');
      expectNoLocalOpenSpec();
    });

    it('treats leftover workspace state as no root at all', async () => {
      fs.mkdirSync(path.join(appRepo, '.openspec-workspace'), { recursive: true });
      fs.writeFileSync(
        path.join(appRepo, '.openspec-workspace', 'view.yaml'),
        'version: 1\nname: platform\ncontext: null\nlinks: {}\n'
      );

      const result = await runCLI(['status'], { cwd: appRepo, env });
      expect(result.exitCode).toBe(1);
      expect(result.stdout + result.stderr).toContain('team-context');
    });

    it('ignores leftover workspace state when a nearby root exists', async () => {
      const localRepo = path.join(tempDir, 'workspace-repo');
      createOpenSpecRoot(localRepo);
      fs.mkdirSync(path.join(localRepo, '.openspec-workspace'), { recursive: true });
      fs.writeFileSync(
        path.join(localRepo, '.openspec-workspace', 'view.yaml'),
        'version: 1\nname: platform\ncontext: null\nlinks: {}\n'
      );
      createChange(localRepo, 'local-change');

      const result = await runCLI(['status', '--change', 'local-change', '--json'], {
        cwd: localRepo,
        env,
      });
      expect(result.exitCode).toBe(0);
      const json = parseJson(result);
      expect(json.schemaName).toBe('spec-driven');
      expect(json.root.source).toBe('nearest');
      expect(json.root.store_id).toBeUndefined();
    });

    it('works inside the standalone repo itself without a flag', async () => {
      createChange(storeRoot, 'store-change');

      const result = await runCLI(['status', '--change', 'store-change', '--json'], {
        cwd: storeRoot,
        env,
      });
      expect(result.exitCode).toBe(0);
      const json = parseJson(result);
      expect(json.changeName).toBe('store-change');
      expect(json.root).toEqual({ path: storeRoot, source: 'nearest' });
    });

    it('keeps implicit-root behavior when no stores are registered', async () => {
      const isolatedEnv = {
        ...env,
        XDG_DATA_HOME: path.join(tempDir, 'data-empty'),
      };

      const result = await runCLI(['status', '--json'], { cwd: appRepo, env: isolatedEnv });
      expect(result.exitCode).toBe(0);
      const json = parseJson(result);
      expect(json.changes).toEqual([]);
      expect(json.root.source).toBe('implicit');
    });

    // Creating a change in a directory that was never set up silently
    // materializes `openspec/` there (#1645). The creation stays zero-config,
    // but a human who did not mean to adopt this directory has to be told.
    it('says so when the first change creates the root in an unset-up directory', async () => {
      const isolatedEnv = {
        ...env,
        XDG_DATA_HOME: path.join(tempDir, 'data-empty'),
      };

      const created = await runCLI(['new', 'change', 'adopt-me'], {
        cwd: appRepo,
        env: isolatedEnv,
      });
      expect(created.exitCode).toBe(0);
      const firstOutput = created.stdout + created.stderr;
      expect(firstOutput).toContain('no OpenSpec root was found here');
      // Naming the directory it created is the point: the reader has to know
      // what to delete if this was not the project they meant. The path is
      // relative to where the command ran, so it reads the same on Windows.
      expect(firstOutput).toContain('created at openspec/.');
      expect(firstOutput).toContain('openspec init');
      expect(fs.existsSync(path.join(appRepo, 'openspec', 'changes', 'adopt-me'))).toBe(true);

      // The root exists now, so the notice must not repeat on every change.
      const second = await runCLI(['new', 'change', 'already-adopted'], {
        cwd: appRepo,
        env: isolatedEnv,
      });
      expect(second.exitCode).toBe(0);
      expect(second.stdout + second.stderr).not.toContain('no OpenSpec root was found here');
    });

    // Run from a subdirectory and the subdirectory is what gets adopted - the
    // note has to name that directory, not the repository above it.
    it('names the directory it actually adopted when run from a subdirectory', async () => {
      const isolatedEnv = {
        ...env,
        XDG_DATA_HOME: path.join(tempDir, 'data-empty'),
      };
      const nested = path.join(appRepo, 'services', 'billing');
      fs.mkdirSync(nested, { recursive: true });

      const created = await runCLI(['new', 'change', 'adopt-the-subdir'], {
        cwd: nested,
        env: isolatedEnv,
      });
      expect(created.exitCode).toBe(0);
      expect(created.stdout + created.stderr).toContain('created at openspec/.');

      expect(fs.existsSync(path.join(nested, 'openspec', 'changes', 'adopt-the-subdir'))).toBe(
        true
      );
      expect(fs.existsSync(path.join(appRepo, 'openspec'))).toBe(false);
    });

    it('keeps the notice out of JSON output', async () => {
      const isolatedEnv = {
        ...env,
        XDG_DATA_HOME: path.join(tempDir, 'data-empty'),
      };

      const result = await runCLI(['new', 'change', 'adopt-me-quietly', '--json'], {
        cwd: appRepo,
        env: isolatedEnv,
      });
      expect(result.exitCode).toBe(0);
      expect(result.stdout).not.toContain('no OpenSpec root was found here');

      // `root.source` is how a caller in JSON mode learns the same fact.
      const json = parseJson(result);
      expect(json.root.source).toBe('implicit');
    });

    it('keeps list working for a legacy project.md root when no stores are registered', async () => {
      const isolatedEnv = {
        ...env,
        XDG_DATA_HOME: path.join(tempDir, 'data-empty'),
      };
      fs.mkdirSync(path.join(appRepo, 'openspec'), { recursive: true });
      fs.writeFileSync(path.join(appRepo, 'openspec', 'project.md'), '# Project\n');

      const result = await runCLI(['list', '--json'], { cwd: appRepo, env: isolatedEnv });
      expect(result.exitCode).toBe(0);
      expect(result.stderr).toBe('');

      const json = parseJson(result);
      expect(json.changes).toEqual([]);
      expect({
        ...json.root,
        path: fs.realpathSync.native(json.root.path),
      }).toEqual({ path: fs.realpathSync.native(appRepo), source: 'implicit' });
    });

    it('rejects implicit roots for bulk validation and listing', async () => {
      const isolatedEnv = {
        ...env,
        XDG_DATA_HOME: path.join(tempDir, 'data-empty'),
      };

      for (const args of [
        ['validate', '--all'],
        ['validate', '--changes'],
        ['validate', '--specs'],
        ['list'],
        ['list', '--specs'],
      ]) {
        const result = await runCLI(args, { cwd: appRepo, env: isolatedEnv });
        expect(result.exitCode).toBe(1);
        expect(result.stdout).toBe('');
        expect(result.stderr).toContain(
          'Error: No OpenSpec root found from the current directory.'
        );
        expect(result.stderr).not.toContain('No items found to validate.');
        expect(result.stderr).not.toContain('No active changes found.');
        expect(result.stderr).not.toContain('No specs found.');
      }
    });

    it('reports missing roots as JSON instead of fabricating an implicit root', async () => {
      const isolatedEnv = {
        ...env,
        XDG_DATA_HOME: path.join(tempDir, 'data-empty'),
      };

      for (const args of [
        ['validate', '--all', '--json'],
        ['validate', '--changes', '--json'],
        ['validate', '--specs', '--json'],
        ['list', '--json'],
        ['list', '--specs', '--json'],
      ]) {
        const result = await runCLI(args, { cwd: appRepo, env: isolatedEnv });
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toBe('');

        const json = parseJson(result);
        if (args[0] === 'validate') {
          expect(json).not.toHaveProperty('root');
        } else {
          expect(json.root).toBeNull();
          expect(json[args.includes('--specs') ? 'specs' : 'changes']).toEqual([]);
        }
        expect(json.status[0]).toEqual(
          expect.objectContaining({
            severity: 'error',
            code: 'no_openspec_root',
            message: 'No OpenSpec root found from the current directory.',
          })
        );
      }
    });

    // The generated workflows read `root` from `openspec list --json` to decide
    // whether a project is set up (#1645). That answer has to stay honest when
    // stores are registered but this directory has no root of its own -
    // an implicit root here would read as "set up" and the workflow would
    // scaffold a change into an unrelated repository.
    it('reports a missing root as JSON when only stores are registered', async () => {
      const result = await runCLI(['list', '--json'], { cwd: appRepo, env });

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe('');

      const json = parseJson(result);
      expect(json.root).toBeNull();
      expect(json.changes).toEqual([]);
      expect(json.status[0]).toEqual(
        expect.objectContaining({
          severity: 'error',
          code: 'no_root_with_registered_stores',
        })
      );
    });

    it('still accepts an existing root with no items', async () => {
      const isolatedEnv = {
        ...env,
        XDG_DATA_HOME: path.join(tempDir, 'data-empty'),
      };
      createOpenSpecRoot(appRepo);

      const result = await runCLI(['validate', '--all', '--json'], {
        cwd: appRepo,
        env: isolatedEnv,
      });
      expect(result.exitCode).toBe(0);
      expect(result.stderr).toBe('');

      const json = parseJson(result);
      expect(json.items).toEqual([]);
      expect(json.summary.totals).toEqual({ items: 0, passed: 0, failed: 0 });
      expect({
        ...json.root,
        path: fs.realpathSync.native(json.root.path),
      }).toEqual({ path: fs.realpathSync.native(appRepo), source: 'nearest' });
    });

    it('preserves direct validation behavior without a root', async () => {
      const isolatedEnv = {
        ...env,
        XDG_DATA_HOME: path.join(tempDir, 'data-empty'),
      };

      const result = await runCLI(['validate', 'missing'], {
        cwd: appRepo,
        env: isolatedEnv,
      });
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("Unknown item 'missing'.");
      expect(result.stderr).not.toContain('No OpenSpec root found');
    });
  });

  describe('archive --json is non-interactive', () => {
    it('fails without a change name instead of opening a picker', async () => {
      createChange(storeRoot, 'store-change');

      const result = await runCLI(['archive', '--store', 'team-context', '--json'], {
        cwd: appRepo,
        env,
      });
      expect(result.exitCode).toBe(1);
      expect(result.stdout.trim().startsWith('{')).toBe(true);
      const json = parseJson(result);
      expect(json.archive).toBeNull();
      expect(json.status[0].code).toBe('archive_change_name_required');
    });

    it('reports no active changes for a selected empty store without init guidance', async () => {
      const blankStoreRoot = path.join(tempDir, 'stores', 'archive-blank-context');
      fs.mkdirSync(path.join(blankStoreRoot, 'openspec'), { recursive: true });
      fs.writeFileSync(
        path.join(blankStoreRoot, 'openspec', 'config.yaml'),
        'schema: spec-driven\n'
      );
      await writeStoreMetadataState(blankStoreRoot, {
        version: 1,
        id: 'archive-blank-context',
      });
      const registered = await runCLI(
        ['store', 'register', blankStoreRoot, '--json'],
        { cwd: appRepo, env }
      );
      expect(registered.exitCode).toBe(0);

      const result = await runCLI(
        ['archive', 'missing-change', '--store', 'archive-blank-context', '--json', '--yes'],
        { cwd: appRepo, env }
      );

      expect(result.exitCode).toBe(1);
      const json = parseJson(result);
      expect(json.archive).toBeNull();
      expect(json.status[0]).toEqual(expect.objectContaining({
        code: 'archive_change_not_found',
        message: "Change 'missing-change' not found. No active changes exist in this root.",
      }));
    });

    it('reports validation failures as diagnostics without stdout prose', async () => {
      createChange(storeRoot, 'bad-change', { deltaSpec: INVALID_DELTA_SPEC });

      const result = await runCLI(
        ['archive', 'bad-change', '--store', 'team-context', '--json', '--yes'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(1);
      expect(result.stdout.trim().startsWith('{')).toBe(true);
      const json = parseJson(result);
      expect(json.archive).toBeNull();
      expect(json.status[0].code).toBe('archive_validation_failed');
      // The change was not archived.
      expect(
        fs.existsSync(path.join(storeRoot, 'openspec', 'changes', 'bad-change'))
      ).toBe(true);
    });

    it('keeps stdout pure when REMOVED deltas target a new spec', async () => {
      createChange(storeRoot, 'removed-change', { deltaSpec: REMOVED_ONLY_DELTA_SPEC });

      const result = await runCLI(
        ['archive', 'removed-change', '--store', 'team-context', '--json', '--yes', '--no-validate'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(0);
      // The "REMOVED requirement(s) ignored for new spec" warning must not
      // precede or pollute the JSON payload.
      expect(result.stdout.trim().startsWith('{')).toBe(true);
      const json = parseJson(result);
      expect(json.archive.change).toBe('removed-change');
    });

    it('writes no spec when any rebuilt spec fails validation', async () => {
      // Two delta specs in one change: 'aaa-good' targets a new spec and
      // rebuilds cleanly; 'zzz-bad' targets an existing spec whose current
      // requirement has no scenarios, so its rebuilt content fails the
      // validator only at the late rebuilt-validation pass (the prepare-time
      // structure check does not catch missing scenarios).
      const changeDir = createChange(storeRoot, 'two-spec-change', { deltaSpec: null });
      for (const capability of ['aaa-good', 'zzz-bad']) {
        const specDir = path.join(changeDir, 'specs', capability);
        fs.mkdirSync(specDir, { recursive: true });
        fs.writeFileSync(path.join(specDir, 'spec.md'), VALID_DELTA_SPEC);
      }
      const badTargetDir = path.join(storeRoot, 'openspec', 'specs', 'zzz-bad');
      fs.mkdirSync(badTargetDir, { recursive: true });
      const badTargetContent =
        '# zzz-bad\n\n## Purpose\nLegacy.\n\n## Requirements\n\n### Requirement: Old rule SHALL hold\nThe system SHALL hold.\n';
      fs.writeFileSync(path.join(badTargetDir, 'spec.md'), badTargetContent);

      const result = await runCLI(
        ['archive', 'two-spec-change', '--store', 'team-context', '--json', '--yes'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(1);
      const json = parseJson(result);
      expect(json.archive).toBeNull();
      expect(json.status[0].code).toBe('archive_spec_validation_failed');

      // "No files were changed" must be true: the good spec was not created
      // and the bad target is byte-identical.
      expect(
        fs.existsSync(path.join(storeRoot, 'openspec', 'specs', 'aaa-good', 'spec.md'))
      ).toBe(false);
      expect(fs.readFileSync(path.join(badTargetDir, 'spec.md'), 'utf-8')).toBe(
        badTargetContent
      );
      expect(
        fs.existsSync(path.join(storeRoot, 'openspec', 'changes', 'two-spec-change'))
      ).toBe(true);
    });

    it('reports spec-update failures as diagnostics without stdout prose', async () => {
      createChange(storeRoot, 'modified-change', { deltaSpec: MODIFIED_ONLY_DELTA_SPEC });

      const result = await runCLI(
        ['archive', 'modified-change', '--store', 'team-context', '--json', '--yes', '--no-validate'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(1);
      expect(result.stdout.trim().startsWith('{')).toBe(true);
      const json = parseJson(result);
      expect(json.archive).toBeNull();
      expect(json.status[0].code).toBe('archive_spec_update_failed');
      expect(
        fs.existsSync(path.join(storeRoot, 'openspec', 'changes', 'modified-change'))
      ).toBe(true);
    });

    it('refuses incomplete tasks without --yes', async () => {
      createChange(storeRoot, 'wip-change', { tasksDone: false });

      const result = await runCLI(
        ['archive', 'wip-change', '--store', 'team-context', '--json'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(1);
      const json = parseJson(result);
      expect(json.status[0].code).toMatch(/archive_tasks_incomplete|archive_confirmation_required/);
      expect(
        fs.existsSync(path.join(storeRoot, 'openspec', 'changes', 'wip-change'))
      ).toBe(true);
    });
  });

  describe('initiative links are retired from normal change flows', () => {
    it('rejects --initiative and creates no files', async () => {
      const localRepo = path.join(tempDir, 'initiative-repo');
      createOpenSpecRoot(localRepo);

      const result = await runCLI(
        ['new', 'change', 'linked-change', '--initiative', 'billing-launch'],
        { cwd: localRepo, env }
      );
      expect(result.exitCode).toBe(1);
      const output = result.stdout + result.stderr;
      expect(output).toContain('--initiative is no longer supported');
      expect(
        fs.existsSync(path.join(localRepo, 'openspec', 'changes', 'linked-change'))
      ).toBe(false);
    });

    it('removes openspec set change entirely', async () => {
      const localRepo = path.join(tempDir, 'set-change-repo');
      createOpenSpecRoot(localRepo);
      createChange(localRepo, 'existing-change');
      const metadataPath = path.join(
        localRepo,
        'openspec',
        'changes',
        'existing-change',
        '.openspec.yaml'
      );

      const result = await runCLI(
        ['set', 'change', 'existing-change', '--initiative', 'billing-launch'],
        { cwd: localRepo, env }
      );
      expect(result.exitCode).not.toBe(0);
      expect(result.stdout + result.stderr).toContain('unknown command');
      expect(fs.existsSync(metadataPath)).toBe(false);

      const help = await runCLI(['--help'], { cwd: localRepo, env });
      expect(help.stdout).not.toContain('Set checked-in OpenSpec metadata');
      expect(help.stdout).not.toMatch(/^\s*set\s/m);
    });
  });

  describe('setup and register point to --store usage', () => {
    it('shows --store usage after setup', async () => {
      const result = await runCLI(
        ['store', 'setup', 'fresh-context', '--path', path.join(tempDir, 'fresh-context'), '--no-init-git'],
        { cwd: appRepo, env }
      );
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('openspec new change <change-id> --store fresh-context');
    });

    it('shows --store usage after register', async () => {
      const registerRoot = path.join(tempDir, 'register-context');
      createOpenSpecRoot(registerRoot);
      await writeStoreMetadataState(registerRoot, {
        version: 1,
        id: 'register-context',
      });

      const result = await runCLI(['store', 'register', registerRoot], {
        cwd: appRepo,
        env,
      });
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('openspec new change <change-id> --store register-context');
    });
  });
});
