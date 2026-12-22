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
import { serializeConfig } from '../../src/core/config-prompts.js';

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

  it.each([
    ['LF', (text: string) => text],
    ['CRLF', (text: string) => text.replace(/\n/g, '\r\n')],
  ])('is recorded above the examples of a generated config, with %s line endings', async (_, eol) => {
    const before = eol(serializeConfig({ schema: 'spec-driven' }));
    await fs.writeFile(config(), before);

    await rememberProjectSkills(dir);

    expect(await fs.readFile(config(), 'utf8')).toBe(
      before.replace(eol('schema: spec-driven\n'), eol('schema: spec-driven\nskillsScope: project\n'))
    );

    await forgetProjectSkills(dir);

    expect(await fs.readFile(config(), 'utf8')).toBe(before);
  });

  it('changes an existing choice where it is, keeping its comment', async () => {
    await fs.writeFile(config(), 'skillsScope: global # team choice\nschema: spec-driven\n\n# Examples\n');

    await rememberProjectSkills(dir);

    expect(await fs.readFile(config(), 'utf8')).toBe(
      'skillsScope: project # team choice\nschema: spec-driven\n\n# Examples\n'
    );
  });

  it('is still recorded when the config is written in braces', async () => {
    await fs.writeFile(config(), '{schema: spec-driven}\n');

    await rememberProjectSkills(dir);

    expect(keepsProjectSkills(dir)).toBe(true);
  });

  it('is recorded once, however often it is made', async () => {
    await fs.writeFile(config(), 'schema: spec-driven\n');
    const write = vi.spyOn(fs, 'writeFile');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await rememberProjectSkillsAndReport(dir);
    await rememberProjectSkillsAndReport(dir);

    expect(write).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Saved "skillsScope: project". Commit openspec/config.yaml'));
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

  it('preserves the entire config and reports the manual fix after a partial write', async () => {
    const before = '# team settings\nschema: spec-driven\ncontext: Keep this\nskillsScope: global\n';
    await fs.writeFile(config(), before);
    const write = fs.writeFile;
    vi.spyOn(fs, 'writeFile').mockImplementationOnce(async (file, data, options) => {
      await write(file, String(data).slice(0, 12), options);
      throw new Error('ENOSPC: no space left on device');
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await rememberProjectSkillsAndReport(dir);

    expect(await fs.readFile(config(), 'utf8')).toBe(before);
    expect(await fs.readdir(path.dirname(config()))).toEqual(['config.yaml']);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/openspec\/config.yaml.*ENOSPC[\s\S]*skillsScope: project/));
  });

  it('cleans up the temporary file if replacing the config fails', async () => {
    const before = 'schema: spec-driven\n';
    await fs.writeFile(config(), before);
    vi.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('file busy'));

    await expect(rememberProjectSkills(dir)).rejects.toThrow('file busy');

    expect(await fs.readFile(config(), 'utf8')).toBe(before);
    expect(await fs.readdir(path.dirname(config()))).toEqual(['config.yaml']);
  });

  it.skipIf(process.platform === 'win32')('preserves shared permissions and respects a read-only config', async () => {
    await fs.writeFile(config(), 'schema: spec-driven\n');
    await fs.chmod(config(), 0o664);
    await rememberProjectSkills(dir);
    expect((await fs.stat(config())).mode & 0o777).toBe(0o664);

    await forgetProjectSkills(dir);
    await fs.chmod(config(), 0o444);
    await expect(rememberProjectSkills(dir)).rejects.toThrow(/not writable/);
    expect(await fs.readFile(config(), 'utf8')).toBe('schema: spec-driven\n');
  });

  it.skipIf(process.platform === 'win32')('updates an in-project symlink target and refuses an external one', async () => {
    const target = path.join(dir, 'team.yaml');
    await fs.writeFile(target, 'schema: spec-driven\n');
    await fs.symlink(target, config());
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await rememberProjectSkillsAndReport(dir);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Commit team.yaml'));
    expect(await fs.readlink(config())).toBe(target);
    expect(await fs.readFile(target, 'utf8')).toContain('skillsScope: project');

    const other = path.join(dir, 'other');
    await fs.mkdir(path.join(other, 'openspec'), { recursive: true });
    const link = path.join(other, 'openspec', 'config.yaml');
    await fs.symlink(target, link);
    await expect(rememberProjectSkills(other)).rejects.toThrow(/outside the allowed directory/);
    expect(await fs.readlink(link)).toBe(target);
  });

  it.skipIf(process.platform === 'win32')('keeps the original config if its group cannot be preserved', async () => {
    const before = 'schema: spec-driven\n';
    await fs.writeFile(config(), before);
    const { gid } = await fs.stat(config());
    const stat = fs.stat;
    vi.spyOn(fs, 'stat').mockImplementation(async (file) => {
      const info = await stat(file);
      if (String(file).endsWith('.tmp')) info.gid = gid + 1;
      return info;
    });
    const chown = vi.spyOn(fs, 'chown').mockRejectedValueOnce(new Error('cannot change group'));

    await expect(rememberProjectSkills(dir)).rejects.toThrow('cannot change group');

    expect(chown).toHaveBeenCalledWith(expect.any(String), -1, gid);
    expect(await fs.readFile(config(), 'utf8')).toBe(before);
    expect(await fs.readdir(path.dirname(config()))).toEqual(['config.yaml']);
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
