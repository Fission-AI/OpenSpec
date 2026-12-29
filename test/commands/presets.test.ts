import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'yaml';

import { getGlobalDataDir, registerStore } from '../../src/core/index.js';
import { createOpenSpecRoot } from '../helpers/openspec-fixtures.js';
import { presetsYaml, writePreset, writeSchema } from '../helpers/presets.js';
import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import { cleanupTempPath } from '../helpers/temp-cleanup.js';

describe('presets', { timeout: 30_000 }, () => {
  let tempDir: string;
  let root: string;
  let collection: string;
  let env: NodeJS.ProcessEnv;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-presets-')));
    root = path.join(tempDir, 'app');
    collection = path.join(tempDir, 'presets');
    createOpenSpecRoot(root);
    fs.mkdirSync(collection);
    env = {
      XDG_DATA_HOME: path.join(tempDir, 'data'),
      XDG_CONFIG_HOME: path.join(tempDir, 'config'),
    };
  });

  afterEach(() => cleanupTempPath(tempDir));

  const run = (args: string[], cwd = root): Promise<RunCLIResult> => runCLI(args, { cwd, env });
  const json = (result: RunCLIResult): any => JSON.parse(result.stdout);
  const configure = (content: string, dir = root) =>
    fs.writeFileSync(path.join(dir, 'openspec', 'config.yaml'), content);
  const link = (...use: string[]) => configure(presetsYaml([{ path: collection, use }]));

  describe('linking', () => {
    it('runs commands in a project whose presets are valid', async () => {
      writePreset(collection, 'strict-tdd', 'schema: spec-driven\n');
      link('strict-tdd');
      const result = await run(['status', '--json']);
      expect(result.exitCode).toBe(0);
      expect(json(result).changes).toEqual([]);
    });

    it('picks up an edit to a local folder on the next command', async () => {
      writePreset(collection, 'strict-tdd', 'schema: spec-driven\n');
      link('strict-tdd');
      expect((await run(['status'])).exitCode).toBe(0);
      writePreset(collection, 'strict-tdd', 'rule: oops\n');
      expect((await run(['status'])).exitCode).toBe(1);
    });

    it("reads a relative path from config.yaml's folder, in any folder", async () => {
      writePreset(collection, 'strict-tdd', 'schema: spec-driven\n');
      const relative = '../../presets';
      configure(presetsYaml([{ path: relative, use: ['strict-tdd'] }]));
      const subfolder = path.join(root, 'openspec', 'changes');
      for (const cwd of [root, subfolder]) {
        const result = await runCLI(['new', 'change', `in-${path.basename(cwd)}`], { cwd, env });
        expect(result.exitCode, result.stderr).toBe(0);
        expect(result.stdout).toContain('Preset: strict-tdd');
      }
    });

    it.each<[string, () => void, string]>([
      ['a path that starts with ~', () => configure('presets: [{path: ~/presets, use: [a]}]\n'), '~/presets'],
      ['a missing preset', () => link('missing'), "'missing'"],
      [
        'a preset that sets an unsupported field',
        () => {
          writePreset(collection, 'bad', 'schema: spec-driven\nrule: oops\n');
          link('bad');
        },
        'rule',
      ],
      [
        'a missing folder',
        () => configure(presetsYaml([{ path: path.join(tempDir, 'gone'), use: ['a'] }])),
        'openspec preset add a <repo>',
      ],
    ])('stops on %s', async (_, setUp, expected) => {
      setUp();
      const result = await run(['status', '--json']);
      expect(result.exitCode).toBe(1);
      const [status] = json(result).status;
      expect(status.code).toMatch(/^preset_/);
      expect(`${status.message} ${status.fix}`).toContain(expected);

      const text = await run(['status']);
      expect(text.exitCode).toBe(1);
      expect(text.stderr).toContain(status.message);
      expect(text.stderr).toContain(`Fix: ${status.fix}`);
    });

    it.each([['list'], ['context'], ['instructions', 'create']])(
      'still reports the root when a preset error stops openspec %s %s',
      async (...args) => {
        link('missing');
        const result = await run([...args.filter(Boolean), '--json']);
        expect(result.exitCode).toBe(1);
        expect(json(result).root).toMatchObject({ path: root });
        expect(json(result).status[0].code).toMatch(/^preset_/);
      }
    );

    it('stops archive before it changes anything', async () => {
      link('missing');
      const change = path.join(root, 'openspec', 'changes', 'add-login');
      fs.mkdirSync(change);
      fs.writeFileSync(path.join(change, 'proposal.md'), '# Login\n');
      const result = await run(['archive', 'add-login', '--yes', '--json']);
      expect(result.exitCode).toBe(1);
      expect(json(result).archive).toBeNull();
      expect(json(result).root).toMatchObject({ path: root });
      expect(json(result).status[0].code).toMatch(/^preset_/);
      expect(fs.existsSync(change)).toBe(true);
    });

    it.each([['validate'], ['show']])('stops openspec change %s', async (command) => {
      link('missing');
      const result = await run(['change', command, 'add-login', '--json']);
      expect(result.exitCode).toBe(1);
      expect(json(result).status[0].code).toBe('preset_not_found');
    });

    it('runs commands that do not need presets', async () => {
      link('missing');
      expect((await run(['doctor'])).exitCode).toBe(0);
      expect((await run(['update'])).stderr).not.toContain('missing');
      const init = await run(['init', '--tools', 'none']);
      expect(init.exitCode).toBe(0);
    });
  });

  describe('a change that uses a preset', () => {
    const changeDir = (name: string) => path.join(root, 'openspec', 'changes', name);
    const addChange = (name: string, metadata: string, files: Record<string, string> = {}) => {
      fs.mkdirSync(changeDir(name), { recursive: true });
      fs.writeFileSync(path.join(changeDir(name), '.openspec.yaml'), metadata);
      for (const [file, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(changeDir(name), file), content);
      }
    };

    describe('that is not linked', () => {
      beforeEach(() => {
        writePreset(collection, 'other', 'schema: spec-driven\n');
        link('other');
        addChange('add-login', 'preset: strict-tdd\n', {
          'proposal.md': '# Login\n',
          'tasks.md': '- [x] a\n- [ ] b\n',
        });
      });

      it.each<[string[]]>([
        [['status', '--change', 'add-login']],
        [['instructions', 'proposal', '--change', 'add-login']],
        [['instructions', 'apply', '--change', 'add-login']],
        [['instructions', 'archive', '--change', 'add-login']],
        [['validate', 'add-login']],
        [['show', 'add-login']],
        [['show', 'add-login', '--type', 'change']],
        [['change', 'validate', 'add-login']],
        [['change', 'show', 'add-login']],
        [['archive', 'add-login', '--yes']],
        [['archive', 'add-login', '--yes', '--no-validate']],
      ])('stops openspec %j', async (args) => {
        const result = await run([...args, '--json']);
        expect(result.exitCode).toBe(1);
        const [status] = json(result).status;
        expect(status.code).toBe('preset_not_linked');
        expect(status.message).toContain("'strict-tdd'");
        expect(status.fix).toContain('Link it again');

        const text = await run(args);
        expect(text.exitCode).toBe(1);
        expect(text.stderr).toContain(status.message);
        expect(fs.existsSync(changeDir('add-login'))).toBe(true);
      });

      it('still lists the change', async () => {
        const result = await run(['list', '--json']);
        expect(result.exitCode).toBe(0);
        expect(json(result).changes).toMatchObject([
          { name: 'add-login', completedTasks: 1, totalTasks: 2 },
        ]);
      });

      it('reports only that change when checking several', async () => {
        addChange('other', 'preset: other\n');
        const statuses = json(await run(['status', '--all', '--json'])).changes;
        expect(statuses[0].status[0].code).toBe('preset_not_linked');
        expect(statuses[1].changeName).toBe('other');
        expect(statuses[1].artifacts).toBeDefined();

        const items = json(await run(['validate', '--changes', '--json'])).items;
        expect(items.find((item: any) => item.id === 'add-login').issues).toMatchObject([
          { level: 'ERROR', message: expect.stringContaining("'strict-tdd'") },
        ]);
      });
    });

    it.each([
      ['a blank preset', 'preset:\n'],
      ['a preset that is not a name', 'preset: [a]\n'],
      ['invalid YAML that names a preset', 'preset: a\ngoal: [\n'],
      ['invalid flow-style YAML that names a preset', '{preset: strict-tdd, goal: [\n'],
      ['invalid JSON-style YAML that names a preset', '{"preset": "strict-tdd", "goal": [\n'],
      ['JSON-style metadata with a missing comma', '{"goal": "a" "preset": "strict-tdd"}\n'],
    ])('stops on %s', async (_, metadata) => {
      addChange('add-login', metadata);
      for (const command of [['status'], ['instructions', 'proposal'], ['instructions', 'archive']]) {
        const result = await run([...command, '--change', 'add-login', '--json']);
        expect(result.exitCode).toBe(1);
        expect(json(result).status[0].code).toBe('preset_unreadable');
      }
      const archived = await run(['archive', 'add-login', '--yes', '--json']);
      expect(archived.exitCode).toBe(1);
      expect(json(archived).status[0].code).toBe('preset_unreadable');
      expect(fs.existsSync(path.join(root, 'openspec', 'changes', 'add-login'))).toBe(true);
    });

    it('uses the schema of its own preset when several have the same name', async () => {
      const second = path.join(tempDir, 'second');
      writeSchema(path.join(collection, 'schemas'), 'tdd', ['tests'], 'first');
      writeSchema(path.join(second, 'schemas'), 'tdd', ['cases'], 'second');
      writeSchema(path.join(root, 'openspec', 'schemas'), 'tdd', ['plan'], 'project');
      // Each one counts tasks in a file of its own.
      for (const [dir, id] of [
        [path.join(collection, 'schemas'), 'tests'],
        [path.join(second, 'schemas'), 'cases'],
        [path.join(root, 'openspec', 'schemas'), 'plan'],
      ]) {
        fs.appendFileSync(
          path.join(dir, 'tdd', 'schema.yaml'),
          `apply:\n  requires: [${id}]\n  tracks: ${id}.md\n  instruction: From ${id}.\n`
        );
      }
      writePreset(collection, 'one', 'schema: tdd\n');
      writePreset(second, 'two', 'schema: tdd\n');
      configure(
        presetsYaml([
          { path: collection, use: ['one'] },
          { path: second, use: ['two'] },
        ])
      );
      addChange('a', 'preset: one\n', { 'tests.md': '- [x] 1.1 a\n' });
      addChange('b', 'preset: two\n', { 'cases.md': '- [ ] 1.1 a\n- [ ] 1.2 b\n' });
      addChange('c', 'schema: tdd\n', { 'plan.md': '- not a task\n' });

      const expected = { a: ['tests', 'first'], b: ['cases', 'second'], c: ['plan', 'project'] };
      for (const [change, [artifact, from]] of Object.entries(expected)) {
        const status = json(await run(['status', '--change', change, '--json']));
        expect(status.schemaName).toBe('tdd');
        expect(status.artifacts.map((a: any) => a.id)).toEqual([artifact]);
        expect(status.applyRequires).toEqual([artifact]);

        const write = json(await run(['instructions', artifact, '--change', change, '--json']));
        expect(write.template).toBe(`# ${artifact} from ${from}\n`);

        const apply = json(await run(['instructions', 'apply', '--change', change, '--json']));
        expect(Object.keys(apply.contextFiles)).toEqual([artifact]);
      }

      const listed = json(await run(['list', '--json', '--sort', 'name'])).changes;
      expect(listed.map((c: any) => [c.name, c.completedTasks, c.totalTasks])).toEqual([
        ['a', 1, 1],
        ['b', 0, 2],
        ['c', 0, 0],
      ]);

      // Only c's tracked file has no checkboxes.
      const items = json(await run(['validate', '--changes', '--json'])).items;
      const checkboxWarnings = items.filter((item: any) =>
        item.issues.some((issue: any) => issue.level === 'WARNING' && /plan\.md|cases\.md|tests\.md/.test(issue.path))
      );
      expect(checkboxWarnings.map((item: any) => item.id)).toEqual(['c']);
    });

    it("uses the built-in schema even if the project has one with its name", async () => {
      writeSchema(path.join(root, 'openspec', 'schemas'), 'spec-driven', ['plan'], 'project');
      writePreset(collection, 'plain', 'schema: spec-driven\n');
      link('plain');
      addChange('a', 'preset: plain\n');
      addChange('b', 'schema: spec-driven\n');
      const artifacts = async (name: string) =>
        json(await run(['status', '--change', name, '--json'])).artifacts.map((a: any) => a.id);
      expect(await artifacts('a')).toEqual(['proposal', 'specs', 'design', 'tasks']);
      expect(await artifacts('b')).toEqual(['plan']);
    });

    it('can use another schema for one command', async () => {
      writeSchema(path.join(collection, 'schemas'), 'tdd', ['tests']);
      writePreset(collection, 'strict', 'schema: tdd\n');
      link('strict');
      addChange('a', 'preset: strict\n');
      const status = json(await run(['status', '--change', 'a', '--schema', 'spec-driven', '--json']));
      expect(status.schemaName).toBe('spec-driven');
    });

    it('honors skip_specs', async () => {
      writePreset(collection, 'plain', 'schema: spec-driven\n');
      link('plain');
      addChange('a', 'preset: plain\nskip_specs: true\n', { 'tasks.md': '- [ ] 1.1 a\n' });
      const result = await run(['validate', 'a', '--json']);
      expect(result.exitCode, result.stdout).toBe(0);
    });
  });

  describe('creating a change', () => {
    const create = (...args: string[]) => run(['new', 'change', 'add-login', ...args]);
    const metadataPath = () =>
      path.join(root, 'openspec', 'changes', 'add-login', '.openspec.yaml');
    const metadata = () => parse(fs.readFileSync(metadataPath(), 'utf-8'));

    beforeEach(() => {
      writeSchema(path.join(collection, 'schemas'), 'tdd', ['tests']);
      writeSchema(path.join(root, 'openspec', 'schemas'), 'docs', ['outline']);
      writePreset(collection, 'strict-tdd', 'schema: tdd\n');
      writePreset(collection, 'lightweight-tdd', 'schema: spec-driven\n');
      link('strict-tdd', 'lightweight-tdd');
    });

    it('uses the first linked preset, and saves only its name', async () => {
      configure(
        `schema: docs\n${presetsYaml([{ path: collection, use: ['strict-tdd', 'lightweight-tdd'] }])}`
      );
      const result = await create();
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stdout).toContain('Schema: tdd\nPreset: strict-tdd\n');
      expect(metadata()).toEqual({
        preset: 'strict-tdd',
        created: expect.any(String),
        skip_specs: true,
      });
    });

    it('uses the preset named by --preset', async () => {
      const result = await create('--preset', 'lightweight-tdd', '--json');
      expect(result.exitCode, result.stderr).toBe(0);
      expect(json(result).change).toMatchObject({
        schema: 'spec-driven',
        preset: 'lightweight-tdd',
      });
      expect(metadata()).toEqual({ preset: 'lightweight-tdd', created: expect.any(String) });
    });

    it('uses no preset with --schema', async () => {
      const result = await create('--schema', 'docs', '--json');
      expect(result.exitCode, result.stderr).toBe(0);
      expect(json(result).change.schema).toBe('docs');
      expect(json(result).change).not.toHaveProperty('preset');
      expect(metadata()).toMatchObject({ schema: 'docs' });
      expect(metadata()).not.toHaveProperty('preset');
    });

    it.each([
      [['--preset', 'strict-tdd', '--schema', 'docs'], 'Choose either --preset or --schema'],
      [['--preset', 'other'], 'Linked presets: strict-tdd, lightweight-tdd.'],
    ])('stops on %j', async (args, message) => {
      const result = await create(...args);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(message);
      expect(json(await create(...args, '--json')).status[0].code).toMatch(/^preset_/);
      expect(fs.existsSync(path.dirname(metadataPath()))).toBe(false);
    });

    it("says the project links no presets when --preset can't be found", async () => {
      configure('schema: spec-driven\n');
      const result = await create('--preset', 'strict-tdd');
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("This project doesn't link any presets.");
    });

    it('keeps the schema of a change that was created before presets were linked', async () => {
      configure('schema: docs\n');
      expect((await create()).exitCode).toBe(0);
      link('strict-tdd');
      const status = json(await run(['status', '--change', 'add-login', '--json']));
      expect(status.schemaName).toBe('docs');
      expect(status).not.toHaveProperty('preset');
    });
  });

  describe("showing a change's preset", () => {
    const commands: string[][] = [
      ['status'],
      ['instructions', 'proposal'],
      ['instructions', 'apply'],
      ['instructions', 'archive'],
    ];
    const inChange = (args: string[], ...more: string[]) =>
      run([...args, '--change', 'add-login', ...more]);

    it('names the preset', async () => {
      writePreset(collection, 'plain', 'schema: spec-driven\n');
      link('plain');
      await run(['new', 'change', 'add-login']);
      for (const args of commands) {
        const text = await inChange(args);
        expect(text.stdout.split(/\r?\n/), args.join(' ')).toContain('Preset: plain');
        expect(json(await inChange(args, '--json')).preset, args.join(' ')).toBe('plain');
      }
    });

    it('says nothing about presets for a change without one', async () => {
      await run(['new', 'change', 'add-login']);
      const before = await Promise.all(commands.map((args) => inChange(args)));
      writePreset(collection, 'plain', 'schema: spec-driven\n');
      link('plain');
      for (const [index, args] of commands.entries()) {
        expect((await inChange(args)).stdout).toBe(before[index].stdout);
        const { preset } = json(await inChange(args, '--json'));
        expect(preset, args.join(' ')).toBeUndefined();
      }
    });
  });

  describe("a preset collection's schemas", () => {
    beforeEach(() => {
      writeSchema(path.join(collection, 'schemas'), 'tdd', ['tests']);
      writePreset(collection, 'strict', 'schema: tdd\n');
    });

    it("can't be named by config.yaml", async () => {
      configure(`schema: tdd\n${presetsYaml([{ path: collection, use: ['strict'] }])}`);
      fs.mkdirSync(path.join(root, 'openspec', 'changes', 'a'));
      const result = await run(['status', '--change', 'a']);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("Schema 'tdd' not found");
    });

    it("can't be named by --schema", async () => {
      link('strict');
      const result = await run(['new', 'change', 'add-login', '--schema', 'tdd']);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("Schema 'tdd' not found");
      expect(fs.existsSync(path.join(root, 'openspec', 'changes', 'add-login'))).toBe(false);
    });

    it("aren't listed", async () => {
      link('strict');
      const result = await run(['schemas', '--json']);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).not.toContain('tdd');
    });
  });

  describe('stores', () => {
    let store: string;

    beforeEach(async () => {
      store = path.join(tempDir, 'team');
      createOpenSpecRoot(store);
      await registerStore({
        id: 'team',
        localPath: store,
        globalDataDir: getGlobalDataDir({ env }),
      });
    });

    it('reads presets from the selected store', async () => {
      configure(presetsYaml([{ path: collection, use: ['missing'] }]), store);
      expect((await run(['status', '--json'])).exitCode).toBe(0);
      const result = await run(['status', '--store', 'team', '--json']);
      expect(result.exitCode).toBe(1);
      expect(json(result).status[0].code).toBe('preset_not_found');
    });

    it('stops when a repo that only points to a store links presets', async () => {
      const pointer = path.join(tempDir, 'pointer');
      fs.mkdirSync(path.join(pointer, 'openspec'), { recursive: true });
      configure('store: team\n', pointer);
      expect((await run(['status', '--json'], pointer)).exitCode).toBe(0);

      configure(`store: team\n${presetsYaml([{ path: collection, use: ['a'] }])}`, pointer);
      const result = await run(['status', '--json'], pointer);
      expect(result.exitCode).toBe(1);
      expect(json(result).status[0].code).toMatch(/^preset_/);
      expect(json(result).status[0].fix).toContain("store's openspec/config.yaml");
    });
  });
});
