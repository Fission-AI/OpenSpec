import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { createOpenSpecRoot } from '../helpers/openspec-fixtures.js';
import { presetsYaml, writePreset, writeSchema } from '../helpers/presets.js';
import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import { cleanupTempPath } from '../helpers/temp-cleanup.js';

/** A lifecycle block whose actions each run at one hook, like `{ lint: 'change.apply.before' }`. */
const lifecycle = (actions: Record<string, string>): string =>
  `lifecycle: ${JSON.stringify({
    actions: Object.fromEntries(
      Object.keys(actions).map((id) => [id, { instructions: `Do ${id}.` }])
    ),
    triggers: Object.entries(actions).map(([action, on]) => ({ on, action, mode: 'auto' })),
  })}\n`;

describe('preset settings', { timeout: 30_000 }, () => {
  let tempDir: string;
  let root: string;
  let collection: string;
  let env: NodeJS.ProcessEnv;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-preset-settings-'))
    );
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

  const run = (args: string[]): Promise<RunCLIResult> => runCLI(args, { cwd: root, env });
  const json = async (args: string[]): Promise<any> => {
    const result = await run([...args, '--json']);
    return JSON.parse(result.stdout);
  };
  const instructions = (what: string, change: string) =>
    json(['instructions', what, '--change', change]);

  const configPath = () => path.join(root, 'openspec', 'config.yaml');
  const presetPath = (name: string) => path.join(collection, 'presets', `${name}.yaml`);
  /** Writes presets and links them, in order. Each uses the spec-driven schema. */
  const usePresets = (presets: Record<string, string>, projectSettings = '') => {
    for (const [name, settings] of Object.entries(presets)) {
      writePreset(collection, name, `schema: spec-driven\n${settings}`);
    }
    fs.writeFileSync(
      configPath(),
      presetsYaml([{ path: collection, use: Object.keys(presets) }]) + projectSettings
    );
  };
  const addChange = (name: string, preset?: string) => {
    const dir = path.join(root, 'openspec', 'changes', name);
    fs.mkdirSync(dir);
    fs.writeFileSync(
      path.join(dir, '.openspec.yaml'),
      preset ? `preset: ${preset}\n` : 'schema: spec-driven\n'
    );
  };

  describe('context', () => {
    const everyRead = async (change: string) => [
      await instructions('proposal', change),
      await instructions('tasks', change),
      await instructions('apply', change),
      await instructions('archive', change),
    ];

    it("is the preset's, then the project's", async () => {
      usePresets(
        { flags: 'context: "Every feature needs a feature flag"\n' },
        'context: "Tech stack: TypeScript"\n'
      );
      addChange('with', 'flags');
      addChange('without');
      for (const read of await everyRead('with')) {
        expect(read.context).toBe('Every feature needs a feature flag\n\nTech stack: TypeScript');
      }
      for (const read of await everyRead('without')) {
        expect(read.context).toBe('Tech stack: TypeScript');
      }
    });

    it("can be only the preset's", async () => {
      usePresets({ flags: 'context: "Every feature needs a feature flag"\n' });
      addChange('with', 'flags');
      addChange('without');
      for (const read of await everyRead('with')) {
        expect(read.context).toBe('Every feature needs a feature flag');
      }
      for (const read of await everyRead('without')) {
        expect(read.context).toBeUndefined();
      }
    });

    it("stops the command if the preset's is too large", async () => {
      usePresets({ big: `context: "${'x'.repeat(51 * 1024)}"\n` }, 'context: From the project\n');
      addChange('with', 'big');
      addChange('without');
      for (const what of ['proposal', 'apply', 'archive']) {
        for (const change of ['with', 'without']) {
          const result = await run(['instructions', what, '--change', change, '--json']);
          expect(result.exitCode).toBe(1);
          const [{ code, message }] = JSON.parse(result.stdout).status;
          expect(code).toBe('preset_invalid');
          expect(message).toMatch(/^Preset 'big' from .* isn't valid: Context too large/);
        }
      }
    });
  });

  describe('rules', () => {
    it("are the preset's, then the project's", async () => {
      usePresets(
        { strict: 'rules:\n  tasks: [from preset]\n  proposal: [only preset]\n' },
        'rules:\n  tasks: [from project]\n'
      );
      addChange('with', 'strict');
      addChange('without');
      expect((await instructions('tasks', 'with')).rules).toEqual(['from preset', 'from project']);
      expect((await instructions('proposal', 'with')).rules).toEqual(['only preset']);
      expect((await instructions('tasks', 'without')).rules).toEqual(['from project']);
      expect((await instructions('proposal', 'without')).rules).toBeUndefined();
    });

    describe('for artifacts', () => {
      beforeEach(() => {
        writeSchema(path.join(collection, 'schemas'), 'tested', ['test-plan']);
      });

      const read = async (preset: string, project = '') => {
        writePreset(collection, 'tested', `schema: tested\n${preset}`);
        fs.writeFileSync(
          configPath(),
          presetsYaml([{ path: collection, use: ['tested'] }]) + project
        );
        addChange('with', 'tested');
        return run(['instructions', 'test-plan', '--change', 'with', '--json']);
      };

      it("that only the preset's schema has give no warning", async () => {
        const result = await read('rules:\n  test-plan: [a]\n');
        expect(result.stderr).not.toContain('Unknown artifact ID');
        expect(JSON.parse(result.stdout).rules).toEqual(['a']);
      });

      it("that the preset's schema doesn't have give a warning", async () => {
        // The project's schemas do have this one.
        const result = await read('rules:\n  proposal: [a]\n');
        expect(result.exitCode).toBe(0);
        expect(result.stderr).toMatch(/Preset 'tested': Unknown artifact ID in rules: "proposal"/);
      });

      it("that only a linked preset's schema has can be in the project's rules", async () => {
        const result = await read('', 'rules:\n  test-plan: [a]\n');
        expect(result.stderr).not.toContain('Unknown artifact ID');
        addChange('without');
        const other = await run(['instructions', 'proposal', '--change', 'without', '--json']);
        expect(other.stderr).not.toContain('Unknown artifact ID');
      });

      it('that nothing has still give a warning', async () => {
        const result = await read('', 'rules:\n  nothing: [a]\n');
        expect(result.stderr).toContain('Unknown artifact ID in rules: "nothing"');
      });
    });
  });

  it("gives guidance from the preset, then the project", async () => {
    usePresets(
      { strict: 'operations: {apply: {guidance: [from preset]}, archive: {guidance: [only preset]}}\n' },
      'operations: {apply: {guidance: [from project]}}\n'
    );
    addChange('with', 'strict');
    addChange('without');
    expect((await instructions('apply', 'with')).operationGuidance).toEqual([
      'from preset',
      'from project',
    ]);
    expect((await instructions('archive', 'with')).operationGuidance).toEqual(['only preset']);
    expect((await instructions('apply', 'without')).operationGuidance).toEqual(['from project']);
    expect((await instructions('archive', 'without')).operationGuidance).toBeUndefined();
  });

  it("gives each change its own preset's settings", async () => {
    const settings = (name: string) =>
      `context: ${name}\nrules: {tasks: [${name}]}\n` +
      `operations: {archive: {guidance: [${name}]}}\n` +
      lifecycle({ [name]: 'change.archive.before' });
    usePresets({ one: settings('one'), two: settings('two') });
    addChange('a', 'one');
    addChange('b', 'two');
    for (const [change, name] of [['a', 'one'], ['b', 'two']]) {
      const archive = await instructions('archive', change);
      expect(archive.context).toBe(name);
      expect(archive.operationGuidance).toEqual([name]);
      expect(archive.lifecycle.before.map((action: any) => action.id)).toEqual([name]);
      expect((await instructions('tasks', change)).rules).toEqual([name]);
    }
  });

  describe('lifecycle actions', () => {
    const names = (actions: any[]) => actions.map((action) => action.id);

    it("are the preset's, then the project's", async () => {
      usePresets(
        { strict: lifecycle({ lint: 'change.apply.completed' }) },
        lifecycle({ notify: 'change.apply.completed' })
      );
      addChange('with', 'strict');
      addChange('without');
      const apply = await instructions('apply', 'with');
      expect(names(apply.lifecycle.completed)).toEqual(['lint', 'notify']);
      expect(names((await instructions('apply', 'without')).lifecycle.completed)).toEqual(['notify']);
    });

    it('are an error if the preset has an invalid lifecycle block', async () => {
      usePresets(
        { strict: 'lifecycle: {triggers: [{on: change.apply.before, action: none, mode: auto}]}\n' },
        lifecycle({ notify: 'change.apply.before' })
      );
      addChange('with', 'strict');
      addChange('without');
      const apply = await instructions('apply', 'with');
      expect(apply.lifecycle).toBeUndefined();
      expect(apply.lifecycleError.message).toContain(presetPath('strict'));
      expect(apply.lifecycleError.fix).toContain(presetPath('strict'));
      expect(names((await instructions('apply', 'without')).lifecycle.before)).toEqual(['notify']);

      const validate = await json(['validate', '--all']);
      const item = validate.items.find((entry: any) => entry.type === 'config');
      expect(item).toMatchObject({ id: 'lifecycle', valid: false });
      expect(item.issues[0].message).toContain(presetPath('strict'));
    });

    describe('with the same name in a preset and the project', () => {
      beforeEach(() => {
        usePresets(
          {
            other: lifecycle({ lint: 'change.apply.before' }),
            strict: lifecycle({ 'verify-tests': 'change.apply.before' }),
          },
          lifecycle({ 'verify-tests': 'change.apply.before' })
        );
        addChange('with', 'strict');
        addChange('without', 'other');
      });

      it('are an error for a change that uses the preset', async () => {
        for (const read of [
          await instructions('apply', 'with'),
          await instructions('archive', 'with'),
          await json(['instructions', 'create', '--preset', 'strict']),
        ]) {
          expect(read.lifecycle).toBeUndefined();
          const [issue] = read.lifecycleError.issues;
          expect(issue).toContain("'verify-tests'");
          expect(issue).toContain(presetPath('strict'));
          expect(issue).toContain(configPath());
          expect(read.lifecycleError.fix).toContain("Rename or remove 'verify-tests'");
        }
      });

      it('are fine for a change that uses another preset', async () => {
        const apply = await instructions('apply', 'without');
        expect(names(apply.lifecycle.before)).toEqual(['lint', 'verify-tests']);
      });

      it('fail openspec validate --all', async () => {
        const result = await run(['validate', '--all', '--json']);
        expect(result.exitCode).toBe(1);
        const item = JSON.parse(result.stdout).items.find((entry: any) => entry.type === 'config');
        expect(item).toMatchObject({ id: 'lifecycle', valid: false });
        expect(item.issues).toHaveLength(1);
        expect(item.issues[0].message).toContain("'verify-tests'");
        expect(item.issues[0].message).toContain(presetPath('strict'));
        expect(item.issues[0].message).toContain(configPath());
      });

      it("have an error in place of the preset's in openspec lifecycle actions", async () => {
        for (const args of [[], ['--at', 'change.apply.before']]) {
          const result = await run(['lifecycle', 'actions', ...args, '--json']);
          expect(result.exitCode).toBe(0);
          const listed = JSON.parse(result.stdout);
          expect(listed.presets.map((preset: any) => preset.name)).toEqual(['other', 'strict']);
          const { error, ...rest } = listed.presets[1];
          expect(rest).toEqual({ name: 'strict' });
          expect(error.issues[0]).toContain("'verify-tests'");
          expect(error.issues[0]).toContain(presetPath('strict'));
          expect(error.issues[0]).toContain(configPath());
          const own = listed.actions ?? listed.hooks[0].actions;
          expect(names(own)).toEqual(['verify-tests']);

          const text = await run(['lifecycle', 'actions', ...args]);
          expect(text.exitCode).toBe(0);
          expect(text.stdout).toContain(`Error: ${error.issues[0]}`);
          expect(text.stdout).toContain(`Fix: ${error.fix}`);
        }
      });
    });

    describe('in openspec lifecycle actions', () => {
      const list = async (...args: string[]) =>
        (await run(['lifecycle', 'actions', ...args])).stdout.replace(/\r\n/g, '\n');

      beforeEach(() => {
        usePresets(
          {
            strict: lifecycle({ lint: 'change.apply.before', test: 'change.apply.completed' }),
            empty: '',
            unused: 'lifecycle: {actions: {idle: {instructions: Nothing.}}}\n',
            light: lifecycle({ spell: 'change.apply.before' }),
          },
          lifecycle({ notify: 'change.apply.before' })
        );
      });

      it('are grouped by preset', async () => {
        expect(await list()).toContain(
          [
            'change.apply.before',
            '  1. notify (auto): notify',
            '',
            'Preset: strict',
            '',
            'change.apply.before',
            '  1. lint (auto): lint',
            '',
            'change.apply.completed',
            '  1. test (auto): test',
            '',
            'Preset: light',
            '',
            'change.apply.before',
            '  1. spell (auto): spell',
            '',
          ].join('\n')
        );
        const listed = await json(['lifecycle', 'actions']);
        expect(listed.hooks.map((entry: any) => [entry.hook, names(entry.actions)])).toEqual([
          ['change.apply.before', ['notify']],
        ]);
        expect(
          listed.presets.map((preset: any) => [
            preset.name,
            preset.hooks.map((entry: any) => [entry.hook, names(entry.actions)]),
          ])
        ).toEqual([
          ['strict', [['change.apply.before', ['lint']], ['change.apply.completed', ['test']]]],
          ['light', [['change.apply.before', ['spell']]]],
        ]);
      });

      it('can be limited to one hook', async () => {
        expect(await list('--at', 'change.apply.completed')).toBe(
          [
            'change.apply.completed',
            '',
            'Preset: strict',
            '  1. test (auto): test',
            '     | Do test.',
            '',
          ].join('\n')
        );
        const listed = await json(['lifecycle', 'actions', '--at', 'change.apply.before']);
        expect(names(listed.actions)).toEqual(['notify']);
        expect(listed.presets.map((preset: any) => [preset.name, names(preset.actions)])).toEqual([
          ['strict', ['lint']],
          ['light', ['spell']],
        ]);
      });

      it("have an error in place of a preset's if its lifecycle block is invalid", async () => {
        writePreset(collection, 'strict', 'schema: spec-driven\nlifecycle: nope\n');
        const result = await run(['lifecycle', 'actions', '--json']);
        expect(result.exitCode).toBe(0);
        const listed = JSON.parse(result.stdout);
        expect(listed.hooks).toHaveLength(1);
        expect(listed.presets[0]).toMatchObject({
          name: 'strict',
          error: { issues: [expect.stringContaining('lifecycle must be a mapping')] },
        });
        expect(listed.presets[0].error.fix).toContain(presetPath('strict'));
        expect(listed.presets[1].name).toBe('light');
      });

      it('can all be from presets', async () => {
        usePresets({ strict: lifecycle({ lint: 'change.apply.before' }) });
        expect(await list()).toContain('Preset: strict\n\nchange.apply.before\n  1. lint');
      });
    });
  });

  describe('openspec instructions create', () => {
    const create = (...args: string[]) => run(['instructions', 'create', ...args, '--json']);

    beforeEach(() => {
      usePresets(
        {
          'strict-tdd': `context: Strict\n${lifecycle({ lint: 'change.create.before' })}`,
          'lightweight-tdd': 'context: Light\n',
        },
        `context: Project\n${lifecycle({ notify: 'change.create.before' })}`
      );
    });

    const ids = (read: any) => read.lifecycle.before.map((action: any) => action.id);

    it('uses the default preset', async () => {
      const read = JSON.parse((await create()).stdout);
      expect(read).toMatchObject({ preset: 'strict-tdd', context: 'Strict\n\nProject' });
      expect(ids(read)).toEqual(['lint', 'notify']);

      const text = await run(['instructions', 'create']);
      expect(text.stdout).toContain('Preset: strict-tdd\n');
    });

    it('uses the preset named by --preset', async () => {
      const read = JSON.parse((await create('--preset', 'lightweight-tdd')).stdout);
      expect(read).toMatchObject({ preset: 'lightweight-tdd', context: 'Light\n\nProject' });
      expect(ids(read)).toEqual(['notify']);
    });

    it('uses no preset with --schema', async () => {
      const read = JSON.parse((await create('--schema', 'spec-driven')).stdout);
      expect(read).not.toHaveProperty('preset');
      expect(read.context).toBe('Project');
      expect(ids(read)).toEqual(['notify']);
    });

    it.each([
      [['--preset', 'other'], 'preset_not_linked', 'strict-tdd, lightweight-tdd'],
      [['--preset', 'strict-tdd', '--schema', 'spec-driven'], 'preset_and_schema', 'Choose either'],
      [['--schema', 'other'], 'change_error', "Schema 'other' not found"],
    ])('stops on %j, and still reports the root', async (args, code, message) => {
      const result = await create(...args);
      expect(result.exitCode).toBe(1);
      const read = JSON.parse(result.stdout);
      expect(read.root).toMatchObject({ path: root });
      expect(read.status[0]).toMatchObject({ code, message: expect.stringContaining(message) });

      const text = await run(['instructions', 'create', ...args]);
      expect(text.exitCode).toBe(1);
      expect(text.stderr).toContain(message);
    });

    it('does not take --preset for a change', async () => {
      addChange('with', 'strict-tdd');
      for (const what of ['proposal', 'apply', 'archive', 'create']) {
        const result = await run([
          'instructions', what, '--change', 'with', '--preset', 'lightweight-tdd',
        ]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('--preset works only with: openspec instructions create');
      }
    });

    it('reads an artifact named create for a change', async () => {
      writeSchema(path.join(root, 'openspec', 'schemas'), 'custom', ['create']);
      const dir = path.join(root, 'openspec', 'changes', 'custom-change');
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, '.openspec.yaml'), 'schema: custom\n');
      const read = await instructions('create', 'custom-change');
      expect(read).toMatchObject({ artifactId: 'create', schemaName: 'custom' });
    });
  });
});
