import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import {
  forgetProjectSkills,
  keepsProjectSkills,
  rememberProjectSkills,
  rememberProjectSkillsAndReport,
} from '../../src/core/project-skills-scope.js';
import { FileSystemUtils } from '../../src/utils/file-system.js';

describe("a project's choice to keep its skills in the repository", () => {
  let dir: string;
  const config = () => path.join(dir, 'openspec', 'config.yaml');

  beforeEach(async () => {
    dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-skills-scope-')));
    await fs.mkdir(path.join(dir, 'openspec'), { recursive: true });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('is not made until it is recorded', async () => {
    await fs.writeFile(config(), 'schema: spec-driven\n');

    expect(keepsProjectSkills(dir)).toBe(false);
  });

  it('is recorded in openspec/config.yaml, leaving the rest of the file as written', async () => {
    const before = '# Team settings\nschema: spec-driven\n\n# Shown to every agent\ncontext: |\n  We ship on Fridays.\ngithubCopilot:\n  cloudAgent: true\n';
    await fs.writeFile(config(), before);

    const saved = await rememberProjectSkills(dir);

    expect(saved).toBe(config());
    expect(await fs.readFile(config(), 'utf8')).toBe(`${before}skillsScope: project\n`);
    expect(keepsProjectSkills(dir)).toBe(true);
  });

  it('is recorded once, however often it is made', async () => {
    await fs.writeFile(config(), 'schema: spec-driven\n');
    const write = vi.spyOn(FileSystemUtils, 'writeFile');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await rememberProjectSkillsAndReport(dir);
    await rememberProjectSkillsAndReport(dir);

    expect(write).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Commit openspec/config.yaml'));
    expect(await fs.readFile(config(), 'utf8')).toBe('schema: spec-driven\nskillsScope: project\n');
  });

  it.each([
    'skillsScope: &scope global # team\ncontext: *scope\n',
    'context: &scope global\nskillsScope: *scope # team\n',
  ])('leaves a linked scope intact and explains why it needs a manual edit: %s', async (settings) => {
    const before = `schema: spec-driven\n${settings}`;
    await fs.writeFile(config(), before);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await rememberProjectSkillsAndReport(dir);

    expect(await fs.readFile(config(), 'utf8')).toBe(before);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('YAML anchor'));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('skillsScope: project'));
  });

  it('leaves an existing project choice through an alias alone', async () => {
    const before = 'schema: spec-driven\ncontext: &scope project\nskillsScope: *scope # team\n';
    await fs.writeFile(config(), before);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await rememberProjectSkillsAndReport(dir);

    expect(await fs.readFile(config(), 'utf8')).toBe(before);
    expect(log).not.toHaveBeenCalled();
  });

  it('reports a write failure and the manual fix without failing setup', async () => {
    const before = 'schema: spec-driven\nskillsScope: global\n';
    await fs.writeFile(config(), before);
    vi.spyOn(FileSystemUtils, 'writeFile').mockRejectedValue(new Error('permission denied'));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await rememberProjectSkillsAndReport(dir);

    expect(await fs.readFile(config(), 'utf8')).toBe(before);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/permission denied[\s\S]*skillsScope: project/));
  });

  it('creates the config when the project has none', async () => {
    const saved = await rememberProjectSkills(dir);

    expect(saved).toBe(config());
    expect(await fs.readFile(config(), 'utf8')).toBe('schema: spec-driven\nskillsScope: project\n');
    expect(keepsProjectSkills(dir)).toBe(true);
  });

  it('is dropped when the skills leave the repository, and nothing else in the file changes', async () => {
    const before = '# Team settings\nschema: spec-driven\ncontext: |\n  We ship on Fridays.\n';
    await fs.writeFile(config(), before);
    await rememberProjectSkills(dir);

    await forgetProjectSkills(dir);

    expect(await fs.readFile(config(), 'utf8')).toBe(before);
    expect(keepsProjectSkills(dir)).toBe(false);
    // Nothing to drop: the file is not rewritten.
    await forgetProjectSkills(dir);
    expect(await fs.readFile(config(), 'utf8')).toBe(before);
  });

  it.each([
    ['YAML that does not parse', 'schema: spec-driven\n\tbad: [unclosed\n'],
    ['a root that is not a map', '- one\n- two\n'],
  ])('leaves a config with %s untouched and reports nothing saved', async (_label, text) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await fs.writeFile(config(), text);

    await expect(rememberProjectSkills(dir)).rejects.toThrow('valid YAML mapping');
    expect(await fs.readFile(config(), 'utf8')).toBe(text);
    expect(keepsProjectSkills(dir)).toBe(false);
  });

  it('reads only the value project as keeping the skills, and warns about a value it does not know', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await fs.writeFile(config(), 'schema: spec-driven\nskillsScope: global\n');
    expect(keepsProjectSkills(dir)).toBe(false);
    expect(warn).not.toHaveBeenCalled();

    await fs.writeFile(config(), 'schema: spec-driven\nskillsScope: sometimes\n');
    expect(keepsProjectSkills(dir)).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Invalid 'skillsScope' field"));
  });
});
