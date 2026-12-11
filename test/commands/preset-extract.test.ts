import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'yaml';

import { planExtract, runExtract } from '../../src/core/presets/extract.js';
import { resolveOpenSpecRoot } from '../../src/core/root-selection.js';
import { createOpenSpecRoot } from '../helpers/openspec-fixtures.js';
import { presetsYaml, writePreset, writeSchema } from '../helpers/presets.js';
import { runCLI, type RunCLIResult } from '../helpers/run-cli.js';
import { cleanupTempPath } from '../helpers/temp-cleanup.js';

const RULES = `rules: # for agents
  tests:
  - "Test first"   # always
`;
const OPERATIONS = `operations:
  apply:
    guidance:
      - Run the tests
`;
const LIFECYCLE = `lifecycle:
  actions:
    verify-tests:
      instructions: |
        Run the tests.

        Then stop.
  triggers:
    - on: change.apply.completed
      action: verify-tests
      mode: auto
`;
const CONFIG = `# Our config
schema: tdd # ours

context: >
  We build
  things.

${RULES}
${OPERATIONS}
# Hooks
${LIFECYCLE}
skillsScope: project   # keep
`;

describe('openspec preset extract', { timeout: 30_000 }, () => {
  let tempDir: string;
  let root: string;
  let folder: string;
  let dataDir: string;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-preset-extract-'))
    );
    root = path.join(tempDir, 'app');
    folder = path.join(tempDir, 'presets');
    dataDir = path.join(tempDir, 'data');
    createOpenSpecRoot(root);
  });

  afterEach(() => cleanupTempPath(tempDir));

  const run = (args: string[]): Promise<RunCLIResult> =>
    runCLI(args, {
      cwd: root,
      env: { XDG_DATA_HOME: dataDir, XDG_CONFIG_HOME: path.join(tempDir, 'config') },
    });
  const configPath = () => path.join(root, 'openspec', 'config.yaml');
  const config = () => fs.readFileSync(configPath(), 'utf-8');
  const configure = (text: string) => fs.writeFileSync(configPath(), text);
  const schemasDir = () => path.join(root, 'openspec', 'schemas');
  const presetPath = (name = 'strict-tdd') => path.join(folder, 'presets', `${name}.yaml`);
  const preset = () => parse(fs.readFileSync(presetPath(), 'utf-8'));
  const metadataPath = (change: string) =>
    path.join(root, 'openspec', 'changes', change, '.openspec.yaml');
  const addChange = (name: string, metadata: string | null) => {
    fs.mkdirSync(path.dirname(metadataPath(name)), { recursive: true });
    if (metadata !== null) {
      fs.writeFileSync(metadataPath(name), metadata);
    }
  };
  const metadata = (change: string) => fs.readFileSync(metadataPath(change), 'utf-8');
  /** A project with a schema of its own, and settings to extract. */
  const setUp = () => {
    configure(CONFIG);
    writeSchema(schemasDir(), 'tdd', ['tests']);
    writeSchema(schemasDir(), 'docs', ['pages']);
  };
  /** The content of every file in the project and the preset collection. */
  const snapshot = (): Record<string, string> =>
    Object.fromEntries(
      fs
        .readdirSync(tempDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        .filter((file) => file.startsWith(root) || file.startsWith(folder))
        .map((file) => [file, fs.readFileSync(file, 'utf-8')])
    );

  const extract = async (...args: string[]): Promise<RunCLIResult> => {
    const result = await run(['preset', 'extract', ...args]);
    expect(result.exitCode, result.stderr).toBe(0);
    const list = await run(['list', '--json']);
    expect(list.exitCode, list.stdout).toBe(0);
    return result;
  };
  /** Runs a command that must fail, and returns its error. */
  const fails = async (...args: string[]): Promise<string> => {
    const before = snapshot();
    const result = await run(['preset', 'extract', ...args]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^Error: .*\nFix: /);
    expect(snapshot()).toEqual(before);
    return result.stderr;
  };
  const instructions = async (artifact: string, change: string) => {
    const result = await run(['instructions', artifact, '--change', change, '--json']);
    expect(result.exitCode, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };

  it('moves the setup, and links the preset', async () => {
    setUp();
    const { rules, operations, lifecycle } = parse(CONFIG);
    const schema = fs.readFileSync(path.join(schemasDir(), 'tdd', 'schema.yaml'), 'utf-8');

    const { stdout } = await extract('strict-tdd', path.join('..', 'presets'));
    expect(preset()).toEqual({ schema: 'tdd', rules, operations, lifecycle });
    expect(fs.readFileSync(presetPath(), 'utf-8')).toBe(
      `schema: tdd\n\n${RULES}\n${OPERATIONS}\n${LIFECYCLE}`
    );
    expect(parse(config())).toEqual({
      context: 'We build things.\n',
      skillsScope: 'project',
      presets: [{ path: '../../presets', use: ['strict-tdd'] }],
    });
    expect(fs.readFileSync(path.join(folder, 'schemas', 'tdd', 'schema.yaml'), 'utf-8')).toBe(
      schema
    );
    expect(fs.existsSync(path.join(folder, 'schemas', 'tdd', 'templates', 'tests.md'))).toBe(true);
    expect(fs.readdirSync(schemasDir())).toEqual(['docs']);

    expect(stdout).toContain('works only on this machine');
    expect(stdout).toContain('openspec preset add strict-tdd <repo>');
  });

  it('gives new changes the same setup as before', async () => {
    setUp();
    const read = async (name: string) => {
      expect((await run(['new', 'change', name])).exitCode).toBe(0);
      const { rules, context, template } = await instructions('tests', name);
      const { operationGuidance, lifecycle } = await instructions('apply', name);
      return { rules, context, template, operationGuidance, lifecycle };
    };
    const before = await read('one');
    await extract('strict-tdd', folder);
    expect(await read('two')).toEqual(before);
  });

  it('keeps the rest of config.yaml as it was', async () => {
    setUp();
    await extract('strict-tdd', folder);
    expect(config()).toBe(
      `presets:\n  - path: ${folder}\n    use: [strict-tdd]\n\n# Our config\n\ncontext: >\n  We build\n  things.\n\n# Hooks\n\nskillsScope: project   # keep\n`
    );
  });

  it('works with Windows line endings', async () => {
    setUp();
    configure(CONFIG.replace(/\n/g, '\r\n'));
    const { rules, operations, lifecycle } = parse(CONFIG);
    await extract('strict-tdd', folder);
    expect(preset()).toEqual({ schema: 'tdd', rules, operations, lifecycle });
    expect(config().replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it.each([
    ['a built-in schema', 'schema: spec-driven\n'],
    ['no schema', '# Nothing yet\n'],
    ['an empty config', ''],
  ])('uses the built-in schema, without copying it, for %s', async (_, text) => {
    configure(text);
    await extract('strict-tdd', folder);
    expect(preset()).toEqual({ schema: 'spec-driven' });
    expect(fs.readdirSync(folder)).toEqual(['presets']);
  });

  it("moves the project's own version of the default schema when config.yaml sets none", async () => {
    configure('# Nothing yet\n');
    writeSchema(schemasDir(), 'spec-driven', ['tests']);
    await extract('strict-tdd', folder);
    expect(preset()).toEqual({ schema: 'spec-driven' });
    expect(fs.readdirSync(path.join(folder, 'schemas'))).toEqual(['spec-driven']);
    expect(fs.readdirSync(schemasDir())).toEqual([]);
  });

  it('works without a config.yaml', async () => {
    fs.rmSync(configPath());
    await extract('strict-tdd', folder);
    expect(parse(config())).toEqual({ presets: [{ path: folder, use: ['strict-tdd'] }] });
  });

  it('copies a machine-wide schema', async () => {
    const userSchemas = path.join(dataDir, 'openspec', 'schemas');
    writeSchema(userSchemas, 'tdd', ['tests']);
    configure('schema: tdd\n');
    await extract('strict-tdd', folder);
    for (const schemas of [userSchemas, path.join(folder, 'schemas')]) {
      expect(fs.existsSync(path.join(schemas, 'tdd', 'templates', 'tests.md'))).toBe(true);
    }
  });

  it('adds to a preset collection that already has presets and is linked', async () => {
    writePreset(folder, 'other', 'schema: spec-driven\n');
    configure(presetsYaml([{ path: folder, use: ['other'] }]));
    await extract('strict-tdd', folder);
    expect(parse(config()).presets).toEqual([{ path: folder, use: ['other', 'strict-tdd'] }]);
  });

  describe('stops, and changes nothing', () => {
    beforeEach(setUp);

    it('when the preset exists', async () => {
      writePreset(folder, 'strict-tdd', 'schema: spec-driven\n');
      expect(await fails('strict-tdd', folder)).toContain('already a preset');
    });

    it('when the schema exists', async () => {
      writeSchema(path.join(folder, 'schemas'), 'tdd', ['other']);
      expect(await fails('strict-tdd', folder)).toContain(path.join(folder, 'schemas', 'tdd'));
    });

    it('when the preset collection has its own version of a built-in schema', async () => {
      writeSchema(path.join(folder, 'schemas'), 'spec-driven', ['other']);
      configure('schema: spec-driven\n');
      expect(await fails('strict-tdd', folder)).toContain("'spec-driven'");
    });

    it('when the project already links a preset with that name', async () => {
      const other = path.join(tempDir, 'other');
      writePreset(other, 'strict-tdd', 'schema: spec-driven\n');
      configure(CONFIG + presetsYaml([{ path: other, use: ['strict-tdd'] }]));
      expect(await fails('strict-tdd', folder)).toContain('already links');
    });

    it.each([
      ['a preset name with capital letters', ['Strict', '../presets'], 'kebab-case'],
      ['a URL', ['strict', 'https://github.com/acme/presets'], 'folder on this machine'],
      ['a file', ['strict', 'openspec/config.yaml'], 'folder on this machine'],
    ])('when it is given %s', async (_, args, expected) => {
      expect(await fails(...args)).toContain(expected);
    });

    it.each([
      ['YAML', 'schema: [tdd\n', configPath],
      ['YAML, because it has the same key twice', `${CONFIG}schema: tdd\n`, configPath],
      ['schema', 'schema: gone\n', () => "'gone'"],
      ['lifecycle', 'lifecycle:\n  oops: 1\n', () => 'oops'],
    ])("when the project's %s isn't valid", async (_, text, expected) => {
      configure(text);
      expect(await fails('strict-tdd', folder)).toContain(expected());
    });
  });

  it.each([
    ['rules', 'rules: {tasks: Run tests}', "Rules for 'tasks' must be an array of strings"],
    ['operations', 'operations: [apply]', "Invalid 'operations' field"],
  ])("changes nothing when the project's %s can't go in a preset", async (_, text, expected) => {
    configure(`${text}\n`);
    const before = snapshot();
    const { exitCode, stderr } = await run(['preset', 'extract', 'strict-tdd', folder]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`Error: The project's settings aren't valid: ${expected}`);
    expect(stderr).toContain(`Fix: Fix ${configPath()}.`);
    expect(snapshot()).toEqual(before);
  });

  describe('changes in progress', () => {
    it('that use the schema get the preset, in place of it', async () => {
      setUp();
      addChange('add-login', '# Mine\nschema: tdd # why\ngoal: Log in\nx-tracker: 12   # id\n');
      addChange('old', null);
      fs.mkdirSync(path.join(root, 'openspec', 'changes', 'archive', 'done'));

      const { stdout, stderr } = await extract('strict-tdd', folder);
      expect(metadata('add-login')).toBe(
        '# Mine\npreset: strict-tdd # why\ngoal: Log in\nx-tracker: 12   # id\n'
      );
      expect(parse(metadata('old'))).toEqual({ preset: 'strict-tdd' });
      expect(fs.readdirSync(path.join(root, 'openspec', 'changes', 'archive', 'done'))).toEqual([]);
      expect(stdout).toContain('Changes that now use it: add-login, old');
      expect(stderr).not.toContain('Warning');

      for (const change of ['add-login', 'old']) {
        const { preset: name, rules, template } = await instructions('tests', change);
        expect(name).toBe('strict-tdd');
        expect(rules).toEqual(['Test first']);
        expect(template).toContain('# tests from tdd');
      }
    });

    it('that do not are left as they are, with a warning', async () => {
      setUp();
      writePreset(path.join(tempDir, 'other'), 'other', 'schema: spec-driven\n');
      configure(CONFIG + presetsYaml([{ path: path.join(tempDir, 'other'), use: ['other'] }]));
      const others: Record<string, string> = {
        'another-schema': 'schema: docs\n',
        'another-preset': 'preset: other\n',
        'bad-metadata': 'schema: [tdd\n',
      };
      addChange('add-login', 'schema: tdd\n');
      for (const [name, text] of Object.entries(others)) {
        addChange(name, text);
      }

      const { stderr } = await extract('strict-tdd', folder);
      for (const [name, text] of Object.entries(others)) {
        expect(metadata(name)).toBe(text);
      }
      expect(stderr).toContain(
        "Warning: these changes no longer get the project's rules, operations, lifecycle: another-preset, another-schema, bad-metadata"
      );
    });

    it('are not warned about if no settings were moved', async () => {
      addChange('add-login', 'schema: docs\n');
      writeSchema(schemasDir(), 'docs', ['pages']);
      expect((await extract('strict-tdd', folder)).stderr).not.toContain('Warning');
    });
  });

  it('puts everything back if a step fails', async () => {
    setUp();
    addChange('add-login', 'schema: tdd\ngoal: Log in\n');
    addChange('no-metadata', null);
    const before = snapshot();
    const plan = async () =>
      planExtract(await resolveOpenSpecRoot({ startPath: root }), 'strict-tdd', folder);
    const { length } = (await plan()).steps;

    for (let failing = 0; failing < length; failing++) {
      const steps = (await plan()).steps;
      const { run } = steps[failing];
      // Fails after its write, which is the most there is to undo.
      steps[failing].run = () => {
        run();
        throw new Error('Disk full.');
      };
      const failed = { ...(await plan()), steps };
      expect(() => runExtract(failed), `step ${failing}`).toThrowError(
        "Couldn't create the preset: Disk full. Nothing was changed."
      );
      expect(snapshot(), `step ${failing}`).toEqual(before);
      expect(fs.existsSync(folder), `step ${failing}`).toBe(false);
      expect(fs.existsSync(metadataPath('no-metadata')), `step ${failing}`).toBe(false);
    }

    // It still works afterwards.
    await extract('strict-tdd', folder);
  });

  it.each<[string, number, () => string]>([
    ["a change's .openspec.yaml", -2, () => metadataPath('add-login')],
    ['config.yaml', -3, () => configPath()],
    ["the project's schema", -1, () => path.join(schemasDir(), 'tdd')],
  ])('keeps the new preset and schema if %s cannot be put back', async (_, step, notPutBack) => {
    setUp();
    addChange('add-login', 'schema: tdd\n');
    const before = snapshot();
    const plan = await planExtract(await resolveOpenSpecRoot({ startPath: root }), 'strict-tdd', folder);
    // The last step fails after its change, which is the most there is to undo.
    const last = plan.steps.at(-1)!;
    const { run } = last;
    last.run = () => {
      run();
      throw new Error('Disk full.');
    };
    plan.steps.at(step)!.undo = () => {
      throw new Error("Can't write it.");
    };
    const newSchema = path.join(folder, 'schemas', 'tdd');
    expect(() => runExtract(plan)).toThrowError(
      `Couldn't create the preset: Disk full. Then couldn't put everything back: Can't write it. Kept ${presetPath()} and ${newSchema}, so that nothing is lost.`
    );
    // They might be the only copies left.
    expect(preset().rules).toBeDefined();
    expect(fs.existsSync(path.join(newSchema, 'schema.yaml'))).toBe(true);
    // Everything else is put back.
    const after = snapshot();
    for (const [file, text] of Object.entries(before)) {
      if (!file.startsWith(notPutBack())) {
        expect(after[file], file).toBe(text);
      }
    }
  });

  // Root can write to a read-only file.
  it.skipIf(process.getuid?.() === 0)('puts everything back if a file is read-only', async () => {
    setUp();
    addChange('add-login', 'schema: tdd\n');
    addChange('locked', 'schema: tdd\n');
    fs.chmodSync(metadataPath('locked'), 0o444);
    try {
      expect(await fails('strict-tdd', folder)).toContain('Nothing was changed.');
    } finally {
      fs.chmodSync(metadataPath('locked'), 0o644);
    }
  });

  it('keeps a preset collection that was already there when it puts everything back', async () => {
    setUp();
    writePreset(folder, 'other', 'schema: spec-driven\n');
    const before = snapshot();
    const plan = await planExtract(await resolveOpenSpecRoot({ startPath: root }), 'strict-tdd', folder);
    plan.steps.at(-1)!.run = () => {
      throw new Error('Disk full.');
    };
    expect(() => runExtract(plan)).toThrowError('Nothing was changed.');
    expect(snapshot()).toEqual(before);
    expect(fs.existsSync(presetPath('other'))).toBe(true);
  });

  it('loses nothing if it is interrupted', async () => {
    const plan = async () => planExtract(await resolveOpenSpecRoot({ startPath: root }), 'strict-tdd', folder);
    const reset = () => {
      fs.rmSync(folder, { recursive: true, force: true });
      fs.rmSync(schemasDir(), { recursive: true, force: true });
      setUp();
      addChange('add-login', 'schema: tdd\ngoal: Log in\n');
    };
    reset();
    const { length } = (await plan()).steps;
    expect(length).toBe(6); // New folders, schema, preset, config, change, then the old schema.

    for (let done = 0; done <= length; done++) {
      reset();
      (await plan()).steps.slice(0, done).forEach((step) => step.run());

      const everything = Object.values(snapshot()).join('\n');
      for (const text of [RULES, OPERATIONS, LIFECYCLE, 'We build\n', '# tests from tdd', 'goal: Log in']) {
        expect(everything, `after ${done} steps`).toContain(text.trim());
      }
      // The change still works, with the same schema.
      expect((await instructions('tests', 'add-login')).template, `after ${done} steps`).toContain(
        '# tests from tdd'
      );
    }
  });
});
