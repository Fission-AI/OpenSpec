import { skillFolderHash } from '../../src/core/skill-installer.js';
import { version } from '../../package.json';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'fs';
import { existsSync, readFileSync } from 'fs';
import { execFileSync } from 'child_process';
import os from 'os';
import path from 'path';
import { cliProjectRoot, runCLI } from '../helpers/run-cli.js';
import { CommandAdapterRegistry, generateCommands } from '../../src/core/command-generation/index.js';
import { getCommandContents } from '../../src/core/shared/skill-generation.js';
import { stripVolatileFrontmatter } from '../../scripts/skillssh-shared.mjs';

// Every case runs the real CLI in a fresh process with its own throwaway home:
// the `skills` package settles some folders when it loads, so one process
// cannot stand in for two machines.

const CORE_SKILLS = [
  'openspec',
  'openspec-apply-change',
  'openspec-archive-change',
  'openspec-explore',
  'openspec-propose',
  'openspec-sync-specs',
  'openspec-update-change',
];

describe("the repository's own maintainer skills", () => {
  // `npx skills add Fission-AI/OpenSpec` scans the whole repository. The skills
  // in .agents/skills are for working on OpenSpec, so each is marked internal,
  // which is how the skills package knows to leave it out.
  it('are hidden from anyone installing the published skills', async () => {
    const root = path.join(cliProjectRoot, '.agents', 'skills');
    const names = (await fs.readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory());
    expect(names.length).toBeGreaterThan(0);
    for (const { name } of names) {
      const text = (await fs.readFile(path.join(root, name, 'SKILL.md'), 'utf8')).replace(/\r\n/g, '\n');
      const header = text.slice(0, text.indexOf('\n---\n', 4));
      expect(header, name).toMatch(/\nmetadata:\n {2}internal: true(\n|$)/);
    }
  });
});

// Each case runs the CLI several times, and every install is a Git fetch.
describe('skills installed for this machine', { timeout: 60_000 }, () => {
  let box: string;
  let home: string;
  let env: NodeJS.ProcessEnv;

  beforeEach(async () => {
    box = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-global-')));
    home = path.join(box, 'home');
    await fs.mkdir(home, { recursive: true });
    env = {
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: path.join(home, '.config'),
      XDG_DATA_HOME: path.join(home, '.local', 'share'),
      // The `skills` package keeps its global lock file here when this is set.
      XDG_STATE_HOME: path.join(home, '.local', 'state'),
      LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
      APPDATA: path.join(home, 'AppData', 'Roaming'),
      CODEX_HOME: path.join(home, '.codex'),
      CLAUDE_CONFIG_DIR: path.join(home, '.claude'),

      // The suite pins project installs; here the default itself is under test.
      OPENSPEC_SKILLS_SCOPE: '',
    };
  });

  afterEach(async () => {
    await fs.rm(box, { recursive: true, force: true });
  });

  const project = async (name: string): Promise<string> => {
    const dir = path.join(box, name);
    await fs.mkdir(dir, { recursive: true });
    return dir;
  };
  const cli = (cwd: string, ...args: string[]) => runCLI(args, { cwd, env, timeoutMs: 60000 });
  const globalLock = () => path.join(home, '.local', 'state', 'skills', '.skill-lock.json');
  const globalSkill = (name: string) => path.join(home, '.agents', 'skills', name, 'SKILL.md');
  const staleExplore = async () => {
    const old = path.join(cliProjectRoot, 'test/fixtures/released-output/published-skills/v2.0.0-openspec-explore.md');
    const content = readFileSync(old, 'utf8').replaceAll('\r\n', '\n');
    await fs.writeFile(globalSkill('openspec-explore'), content);
    // A 2.0.0 install had no references.
    await fs.rm(path.join(home, '.agents', 'skills', 'openspec-explore', 'references'), { recursive: true, force: true });
    const lock = JSON.parse(readFileSync(globalLock(), 'utf8'));
    lock.skills['openspec-explore'].skillFolderHash = skillFolderHash(new Map([['SKILL.md', content]]));
    await fs.writeFile(globalLock(), JSON.stringify(lock));
    return content;
  };
  const globalSkills = async (): Promise<string[]> => {
    try {
      return (await fs.readdir(path.join(home, '.agents', 'skills'))).sort();
    } catch {
      return [];
    }
  };
  const entries = async (dir: string): Promise<string[]> => (await fs.readdir(dir)).sort();

  it('installs for the machine when a scripted init is told nothing else', async () => {
    const dir = await project('app');
    const result = await cli(dir, 'init', '--tools', 'claude');

    expect(result.exitCode).toBe(0);
    expect(await entries(dir)).toEqual(['openspec']);
    expect(await globalSkills()).toEqual(CORE_SKILLS);
  });

  it('keeps a scripted init in the project when OPENSPEC_SKILLS_SCOPE says so', async () => {
    const dir = await project('app');
    const result = await runCLI(['init', '--tools', 'claude'], {
      cwd: dir,
      env: { ...env, OPENSPEC_SKILLS_SCOPE: 'project' },
      timeoutMs: 60000,
    });

    expect(result.exitCode).toBe(0);
    expect(existsSync(path.join(dir, '.agents', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
    expect(await globalSkills()).toEqual([]);
    expect(existsSync(path.join(home, '.claude'))).toBe(false);

    const bad = await runCLI(['init', '--tools', 'claude'], {
      cwd: await project('other'),
      env: { ...env, OPENSPEC_SKILLS_SCOPE: 'everywhere' },
      timeoutMs: 60000,
    });
    expect(bad.exitCode).toBe(1);
    expect(bad.stderr).toContain('Invalid OPENSPEC_SKILLS_SCOPE "everywhere". Use global or project.');
  });

  it('installs the skills once for the machine and leaves the project with only openspec/', async () => {
    const dir = await project('app');
    const result = await cli(dir, 'init', '--scope', 'global', '--tools', 'claude,codex');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('7 skills in ~/.agents/skills/ for every project on this machine');
    expect(await entries(dir)).toEqual(['openspec']);
    expect(await globalSkills()).toEqual(CORE_SKILLS);
    // Claude Code reads its own folder, so it gets each skill there too.
    expect(readFileSync(path.join(home, '.claude', 'skills', 'openspec-propose', 'SKILL.md'), 'utf8')).toBe(
      readFileSync(globalSkill('openspec-propose'), 'utf8')
    );
    // The `skills` package tracks them in its own lock file.
    const lock = JSON.parse(readFileSync(globalLock(), 'utf8'));
    expect(Object.keys(lock.skills).sort()).toEqual(CORE_SKILLS);
    // Tracked as the release's GitHub tag, so `npx skills update -g` can check them.
    const release = path.dirname(process.env.GIT_CONFIG_GLOBAL!);
    for (const name of CORE_SKILLS) {
      expect(lock.skills[name]).toMatchObject({
        source: 'Fission-AI/OpenSpec',
        sourceType: 'github',
        sourceUrl: 'https://github.com/Fission-AI/OpenSpec.git',
        ref: `v${version}`,
        skillPath: `skills/${name}/SKILL.md`,
        skillFolderHash: execFileSync('git', ['-C', release, 'rev-parse', `v${version}:skills/${name}`], { encoding: 'utf8' }).trim(),
      });
    }
  });

  it("keeps everything else in the skills package's lock file", async () => {
    const other = { source: 'team/skills', sourceType: 'github', skillFolderHash: 'abc' };
    await fs.mkdir(path.dirname(globalLock()), { recursive: true });
    await fs.writeFile(globalLock(), JSON.stringify({
      version: 3,
      skills: { 'team-skill': other, 'openspec-propose': { source: 'old', installedAt: '2026-01-01T00:00:00.000Z' } },
      dismissed: { findSkillsPrompt: true },
      lastSelectedAgents: ['claude-code'],
    }));

    const result = await cli(await project('app'), 'init', '--tools', 'claude');

    expect(result.exitCode, result.stdout + result.stderr).toBe(0);
    const lock = JSON.parse(readFileSync(globalLock(), 'utf8'));
    expect(lock.skills['team-skill']).toEqual(other);
    expect(lock.skills['openspec-propose']).toMatchObject({ source: 'Fission-AI/OpenSpec', installedAt: '2026-01-01T00:00:00.000Z' });
    expect(lock.dismissed).toEqual({ findSkillsPrompt: true });
    expect(lock.lastSelectedAgents).toEqual(['claude-code']);
  });

  it('starts a new lock file when the saved one cannot be read', async () => {
    await fs.mkdir(path.dirname(globalLock()), { recursive: true });
    await fs.writeFile(globalLock(), 'not json');

    const result = await cli(await project('app'), 'init', '--tools', 'claude');

    expect(result.exitCode, result.stdout + result.stderr).toBe(0);
    expect(Object.keys(JSON.parse(readFileSync(globalLock(), 'utf8')).skills).sort()).toEqual(CORE_SKILLS);
  });

  it('installs the same text a project install writes', async () => {
    const inProject = await project('in-project');
    const usesGlobal = await project('uses-global');
    await cli(inProject, 'init', '--scope', 'project', '--tools', 'claude');
    await cli(usesGlobal, 'init', '--scope', 'global', '--tools', 'claude');

    // The published skills carry no version stamp; everything else is the same text.
    for (const name of CORE_SKILLS) {
      expect(readFileSync(globalSkill(name), 'utf8')).toBe(
        stripVolatileFrontmatter(readFileSync(path.join(inProject, '.agents', 'skills', name, 'SKILL.md'), 'utf8'))
      );
    }
  });

  it('refreshes a previous global install to the same skills a fresh installation exposes', async () => {
    const dir = await project('app');
    await cli(dir, 'init', '--scope', 'global', '--tools', 'claude,cursor');
    const canonical = path.join(home, '.agents/skills');
    const toolDir = path.join(home, '.claude/skills');
    const read = () => [canonical, toolDir].map(folder => CORE_SKILLS.map(name => readFileSync(path.join(folder, name, 'SKILL.md'), 'utf8')));
    const fresh = read();
    await staleExplore();
    const note = path.join(canonical, 'openspec-propose/notes.md');
    await fs.writeFile(note, 'Personal instructions');
    const custom = path.join(canonical, 'team-workflow/SKILL.md');
    await fs.mkdir(path.dirname(custom));
    await fs.writeFile(custom, 'Team instructions');
    const excluded = path.join(canonical, 'openspec-onboard');
    await fs.mkdir(excluded);
    await fs.copyFile(path.join(cliProjectRoot, 'skills/openspec-onboard/SKILL.md'), path.join(excluded, 'SKILL.md'));
    const result = await cli(dir, 'update');
    expect(result.exitCode, result.stderr).toBe(0);
    expect(read()).toEqual(fresh);
    expect(existsSync(excluded)).toBe(false);
    expect(readFileSync(custom, 'utf8')).toBe('Team instructions');
    expect(readFileSync(note, 'utf8')).toBe('Personal instructions');
    expect((await cli(dir, 'update')).stdout).toContain('up to date');
  });

  it('rejects a scope it does not know', async () => {
    const result = await cli(await project('app'), 'init', '--scope', 'everywhere', '--tools', 'claude');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Invalid --scope "everywhere". Use global or project.');
  });

  it('uses the global skills for the next project without being told again', async () => {
    await cli(await project('first'), 'init', '--scope', 'global', '--tools', 'claude');
    const second = await project('second');
    const result = await cli(second, 'init', '--tools', 'claude');

    expect(result.exitCode).toBe(0);
    expect(await entries(second)).toEqual(['openspec']);
  });

  it('honours a saved choice of project over a global install', async () => {
    await cli(await project('first'), 'init', '--scope', 'global', '--tools', 'claude');
    const saved = await cli(box, 'config', 'set', 'skillsScope', 'project');
    expect(saved.exitCode).toBe(0);
    const second = await project('second');
    await cli(second, 'init', '--tools', 'claude');

    expect(existsSync(path.join(second, '.agents', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
  });

  it('uses the project config before machine defaults even without installed project skills', async () => {
    const dir = await project('checkout');
    const config = path.join(dir, 'openspec', 'config.yaml');
    const before = 'schema: spec-driven\nskillsScope: project # team\n';
    await fs.mkdir(path.dirname(config));
    await fs.writeFile(config, before);
    env.OPENSPEC_SKILLS_SCOPE = 'global';

    const result = await cli(dir, 'init', '--tools', 'claude');

    expect(result.exitCode, result.stderr).toBe(0);
    expect(existsSync(path.join(dir, '.agents', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
    expect(await globalSkills()).toEqual([]);
    expect(readFileSync(config, 'utf8')).toBe(before);
  });

  it('clears a fresh checkout’s project choice only after an explicit global install succeeds', async () => {
    const dir = await project('checkout');
    const config = path.join(dir, 'openspec', 'config.yaml');
    const before = 'schema: spec-driven\ncontext: Team\nskillsScope: project\n';
    await fs.mkdir(path.dirname(config));
    await fs.writeFile(config, before);
    const move = () => cli(dir, 'init', '--scope', 'global', '--tools', 'claude');
    await fs.mkdir(path.join(home, '.agents'));
    const blocked = path.join(home, '.agents', 'skills');
    await fs.writeFile(blocked, 'not a folder');
    expect((await move()).exitCode).toBe(1);
    expect(readFileSync(config, 'utf8')).toBe(before);
    await fs.unlink(blocked);

    const result = await move();

    expect(result.exitCode, result.stderr).toBe(0);
    expect(await globalSkills()).toEqual(CORE_SKILLS);
    expect(readFileSync(config, 'utf8')).toBe('schema: spec-driven\ncontext: Team\n');
    expect(result.stdout).not.toContain('Commit the removed files');
    expect(await entries(dir)).toEqual(['openspec']);
  });

  it('puts the skills in the project when asked to, even with a global install', async () => {
    await cli(await project('first'), 'init', '--scope', 'global', '--tools', 'claude');
    const second = await project('second');
    await cli(second, 'init', '--scope', 'project', '--tools', 'claude');

    expect(existsSync(path.join(second, '.agents', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
  });

  it('adds tools to the global install and never drops the ones already there', async () => {
    await cli(await project('first'), 'init', '--scope', 'global', '--tools', 'claude');
    await cli(await project('second'), 'init', '--scope', 'global', '--tools', 'qwen');

    expect(existsSync(path.join(home, '.claude', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
    expect(existsSync(path.join(home, '.qwen', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
  });

  it('says so when a tool has no machine-wide folder, and still sets up the rest', async () => {
    const result = await cli(await project('app'), 'init', '--scope', 'global', '--tools', 'claude,eve');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Eve isn't covered by the global skills.");
    expect(await globalSkills()).toEqual(CORE_SKILLS);
  });

  it('sets nothing up when no selected tool can use the global skills', async () => {
    const dir = await project('app');
    const result = await cli(dir, 'init', '--scope', 'global', '--tools', 'eve');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('None of the selected tools are covered by the global skills');
    expect(result.stderr).toContain('openspec init --scope project --tools eve');
    expect(await globalSkills()).toEqual([]);
  });

  it('refuses Copilot cloud files, which need the skills in the project', async () => {
    const result = await cli(await project('app'), 'init', '--scope', 'global', '--tools', 'github-copilot', '--copilot-cloud');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Add --scope project.');
    expect(await globalSkills()).toEqual([]);
  });

  it('never treats the home folder as a project of its own', async () => {
    await cli(await project('app'), 'init', '--scope', 'global', '--tools', 'claude');

    const init = await cli(home, 'init', '--scope', 'global', '--tools', 'claude');
    expect(init.exitCode).toBe(1);
    expect(init.stderr).toContain('This is your home folder, where the global skills live.');
    expect(await globalSkills()).toEqual(CORE_SKILLS);

    await fs.mkdir(path.join(home, 'openspec'), { recursive: true });
    const update = await cli(home, 'update');
    expect(update.exitCode).toBe(0);
    expect(existsSync(path.join(home, '.agents', 'skills', '.openspec-target'))).toBe(false);
    expect(await globalSkills()).toEqual(CORE_SKILLS);
  });

  describe('update', () => {
    it('refreshes the global skills from a project that uses them', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'global', '--tools', 'claude');
      const original = readFileSync(globalSkill('openspec-explore'), 'utf8');
      await staleExplore();

      const result = await cli(dir, 'update');

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('Updated the 7 skills for this machine in ~/.agents/skills');
      expect(result.stdout).not.toContain('No configured tools found');
      expect(readFileSync(globalSkill('openspec-explore'), 'utf8')).toBe(original);
    });

    it('refreshes them from outside any project', async () => {
      await cli(await project('app'), 'init', '--scope', 'global', '--tools', 'claude');
      const old = await staleExplore();
      const plan = JSON.parse((await cli(home, 'update', '--dry-run', '--json')).stdout);
      expect(plan).toMatchObject({
        asks: false,
        globalSkills: { write: 'definite', changes: [
          { path: '~/.agents/skills/openspec-explore/SKILL.md', action: 'update', edit: 'clean' },
          { path: '~/.agents/skills/openspec-explore/references/create-change.md', action: 'add', edit: 'clean' },
          { path: '~/.agents/skills/openspec-explore/references/project-recovery.md', action: 'add', edit: 'clean' },
        ] },
      });

      const preview = await cli(home, 'update', '--dry-run');
      expect(preview.stdout).not.toContain('No file in this folder would change');
      expect(preview.stdout).toContain('~/.agents/skills/openspec-explore/SKILL.md');
      const result = await cli(await project('not-a-project'), 'update');

      expect(result.exitCode).toBe(0);
      expect(readFileSync(globalSkill('openspec-explore'), 'utf8')).not.toBe(old);
    });

    it('still asks for a project when there is no global install', async () => {
      const result = await cli(await project('not-a-project'), 'update');

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("No OpenSpec directory found. Run 'openspec init' first.");
    });

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      "fails when a tool's copy of a removed skill is still there",
      async () => {
        const dir = await project('app');
        await cli(dir, 'init', '--scope', 'global', '--tools', 'claude');
        // A plain copy the package can't delete, where Claude Code's link was.
        const stuck = path.join(home, '.claude', 'skills', 'openspec-propose');
        const text = await fs.readFile(globalSkill('openspec-propose'), 'utf8');
        await fs.rm(stuck, { recursive: true, force: true });
        await fs.mkdir(stuck, { recursive: true });
        await fs.writeFile(path.join(stuck, 'SKILL.md'), text);
        await fs.chmod(stuck, 0o500);
        const configFile = path.join(home, '.config', 'openspec', 'config.json');
        await fs.mkdir(path.dirname(configFile), { recursive: true });
        await fs.writeFile(configFile, JSON.stringify({ profile: 'custom', workflows: [] }));

        try {
          const result = await cli(dir, 'update');

          expect(result.exitCode).toBe(1);
          expect(result.stdout + result.stderr).toContain(`Could not remove ${stuck}`);
          expect(result.stdout).not.toContain('Removed the skills for this machine');
        } finally {
          await fs.chmod(stuck, 0o700);
        }
      }
    );

    it('clears the global skills when the profile has no workflows', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'global', '--tools', 'claude');
      const configFile = path.join(home, '.config', 'openspec', 'config.json');
      await fs.mkdir(path.dirname(configFile), { recursive: true });
      await fs.writeFile(configFile, JSON.stringify({ profile: 'custom', workflows: [] }));

      const result = await cli(dir, 'update');

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('Removed the skills for this machine: your profile has no workflows.');
      expect(await globalSkills()).toEqual([]);

      // The machine still counts as global: the next init does not fall back to the project.
      await fs.writeFile(configFile, JSON.stringify({ ...JSON.parse(readFileSync(configFile, 'utf8')), profile: 'core' }));
      const next = await project('next');
      await cli(next, 'init', '--tools', 'claude');
      expect(await entries(next)).toEqual(['openspec']);
      expect(await globalSkills()).toEqual(CORE_SKILLS);
    });

    it('previews and replaces global edits only with explicit approval', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'global', '--tools', 'claude');
      const original = readFileSync(globalSkill('openspec-propose'), 'utf8');
      const edited = `${original}\nmy note\n`;
      await fs.writeFile(globalSkill('openspec-propose'), edited);

      const result = await cli(dir, 'update', '--dry-run', '--json');

      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({
        asks: true,
        notes: [{ code: 'global-skills' }], failures: [],
        globalSkills: { write: 'possible', changes: [
          { path: '~/.agents/skills/openspec-propose/SKILL.md', action: 'update', edit: 'edited' },
        ] },
      });
      const refused = await cli(home, 'update');
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toContain('~/.agents/skills/openspec-propose/SKILL.md');
      const forced = await cli(home, 'update', '--dry-run', '--json', '--force');
      expect(forced.exitCode).toBe(0);
      expect(JSON.parse(forced.stdout)).toMatchObject({
        asks: false, failures: [], globalSkills: { write: 'definite', changes: expect.arrayContaining([
          { path: '~/.agents/skills/openspec-propose/SKILL.md', action: 'update', edit: 'edited' },
        ]) },
      });
      expect(readFileSync(globalSkill('openspec-propose'), 'utf8')).toBe(edited);
      expect((await cli(home, 'update', '--force')).exitCode).toBe(0);
      expect(readFileSync(globalSkill('openspec-propose'), 'utf8')).toBe(original);
    });

    it('puts back a link that was deleted, even though the text is current', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'global', '--tools', 'claude');
      const link = path.join(home, '.claude', 'skills', 'openspec-explore');
      await fs.rm(link, { recursive: true, force: true });

      const result = await cli(dir, 'update');

      expect(result.exitCode).toBe(0);
      expect(existsSync(path.join(link, 'SKILL.md'))).toBe(true);
    });

    it('marks setup previews as incomplete until tool selection and checks the chosen folder', async () => {
      const dir = await project('team');
      await fs.mkdir(path.join(dir, 'openspec'));
      const note = path.join(home, '.claude/skills/openspec-propose/notes.md');
      await fs.mkdir(path.dirname(note), { recursive: true });
      await fs.writeFile(note, 'personal notes');

      const plan = JSON.parse((await cli(dir, 'update', '--dry-run', '--json')).stdout);
      expect(plan).toMatchObject({
        asks: true, failures: [], globalSkills: { write: 'possible', toolSelectionPending: true },
      });
      expect((await cli(dir, 'update', '--dry-run')).stdout).toContain('Only shared files are shown');
      expect(await globalSkills()).toEqual([]);

      const refused = await cli(dir, 'init', '--scope', 'global', '--tools', 'claude');
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toContain('~/.claude/skills/openspec-propose/notes.md (unknown)');
      expect(await globalSkills()).toEqual([]);
      expect((await cli(dir, 'init', '--scope', 'global', '--tools', 'codex')).exitCode).toBe(0);
      expect(readFileSync(note, 'utf8')).toBe('personal notes');
    });

    it('changes nothing for a machine without the global skills', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');

      const result = await cli(dir, 'update');

      expect(result.exitCode).toBe(0);
      expect(result.stdout).not.toContain('for this machine');
      expect(await globalSkills()).toEqual([]);
    });

    const hint = 'Global skills are out of date. Run openspec update outside this project to update them.';

    // #2331: releases before 2.2 kept MiniMax Code's skills in the home folder.
    // Update took them for a machine-wide install and gave every project one.
    it('keeps a project with its own skills out of the home folder, whatever an older release left there', async () => {
      const leftover = path.join(home, '.minimax', 'skills', 'openspec-propose', 'SKILL.md');
      await fs.mkdir(path.dirname(leftover), { recursive: true });
      await fs.writeFile(leftover, 'from 1.x');
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude,codex');
      const configFile = path.join(home, '.config', 'openspec', 'config.json');
      await fs.mkdir(path.dirname(configFile), { recursive: true });
      await fs.writeFile(configFile, JSON.stringify({ profile: 'custom', workflows: ['propose', 'verify'] }));

      const result = await cli(dir, 'update');
      const again = await cli(dir, 'update', '--force');

      expect(result.exitCode).toBe(0);
      expect(again.exitCode).toBe(0);
      expect(existsSync(path.join(dir, '.agents', 'skills', 'openspec-verify-change', 'SKILL.md'))).toBe(true);
      expect(result.stdout + again.stdout).not.toContain('for this machine');
      expect(result.stdout + again.stdout).not.toContain(hint);
      expect(existsSync(path.join(home, '.agents'))).toBe(false);
      expect(existsSync(globalLock())).toBe(false);
      expect(await entries(path.join(home, '.minimax', 'skills'))).toEqual(['openspec-propose']);
      expect(readFileSync(leftover, 'utf8')).toBe('from 1.x');
    });

    it('updates only the project when it keeps its own skills and the machine has the global ones', async () => {
      const usesGlobal = await project('uses-global');
      await cli(usesGlobal, 'init', '--scope', 'global', '--tools', 'claude');
      const team = await project('team');
      await cli(team, 'init', '--scope', 'project', '--tools', 'claude');
      const projectSkill = path.join(team, '.agents', 'skills', 'openspec-propose', 'SKILL.md');
      const current = readFileSync(globalSkill('openspec-explore'), 'utf8');
      const old = await staleExplore();
      await fs.appendFile(projectSkill, '\nstale\n');
      const lock = readFileSync(globalLock(), 'utf8');

      const plan = await cli(team, 'update', '--dry-run', '--json');
      const result = await cli(team, 'update');

      expect(JSON.parse(plan.stdout).notes).toEqual([]);
      expect(result.exitCode).toBe(0);
      expect(readFileSync(projectSkill, 'utf8')).toBe(readFileSync(globalSkill('openspec-propose'), 'utf8'));
      expect(readFileSync(globalSkill('openspec-explore'), 'utf8')).toBe(old);
      expect(readFileSync(globalLock(), 'utf8')).toBe(lock);
      expect(result.stdout).toContain(hint);
      expect(result.stdout).not.toContain('skills for this machine in ~/.agents/skills');

      // The machine's skills are refreshed where they are used, and then nothing is left to say.
      await cli(usesGlobal, 'update');
      expect(readFileSync(globalSkill('openspec-explore'), 'utf8')).toBe(current);
      expect((await cli(team, 'update')).stdout).not.toContain(hint);
    });

    it("keeps a project out of the home folder while its skills still sit under a tool's old folder", async () => {
      const leftover = path.join(home, '.minimax', 'skills', 'openspec-propose', 'SKILL.md');
      await fs.mkdir(path.dirname(leftover), { recursive: true });
      await fs.writeFile(leftover, 'from 1.x');
      const dir = await project('app');
      await fs.mkdir(path.join(dir, 'openspec'));
      const old = path.join(dir, '.kimi', 'skills', 'openspec-propose', 'SKILL.md');
      await fs.mkdir(path.dirname(old), { recursive: true });
      await fs.writeFile(old, 'from 1.x');

      const plan = await cli(dir, 'update', '--dry-run', '--json');
      const result = await cli(dir, 'update');
      const again = await cli(dir, 'update');

      expect(JSON.parse(plan.stdout).notes.map((note: { code: string }) => note.code)).not.toContain('global-skills');
      expect(JSON.parse(plan.stdout).globalSkills).toBeUndefined();
      expect(result.exitCode).toBe(0);
      expect(again.exitCode).toBe(0);
      expect(existsSync(path.join(dir, '.agents', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
      expect(existsSync(path.join(home, '.agents'))).toBe(false);
      expect(existsSync(globalLock())).toBe(false);
      expect(readFileSync(leftover, 'utf8')).toBe('from 1.x');
    });

    it('keeps a project that records project scope out of the home folder when its profile leaves it no skills', async () => {
      await cli(await project('uses-global'), 'init', '--scope', 'global', '--tools', 'claude');
      const dir = await project('team');
      await fs.mkdir(path.join(dir, 'openspec'));
      await fs.writeFile(path.join(dir, 'openspec', 'config.yaml'), 'schema: spec-driven\nskillsScope: project\n');
      await fs.appendFile(globalSkill('openspec-propose'), '\nstale\n');
      const stale = readFileSync(globalSkill('openspec-propose'), 'utf8');
      const lock = readFileSync(globalLock(), 'utf8');

      const plan = await cli(dir, 'update', '--dry-run', '--json');
      const result = await cli(dir, 'update');

      expect(JSON.parse(plan.stdout).notes.map((note: { code: string }) => note.code)).not.toContain('global-skills');
      expect(JSON.parse(plan.stdout).globalSkills).toBeUndefined();
      expect(readFileSync(globalSkill('openspec-propose'), 'utf8')).toBe(stale);
      expect(readFileSync(globalLock(), 'utf8')).toBe(lock);
      expect(result.stdout).toContain(hint);
      expect(result.stdout).not.toContain('skills for this machine in ~/.agents/skills');
    });

    it('still refreshes the global skills from a project without skills of its own', async () => {
      await cli(await project('first'), 'init', '--scope', 'global', '--tools', 'claude');
      const dir = await project('bare');
      await fs.mkdir(path.join(dir, 'openspec'));
      const current = readFileSync(globalSkill('openspec-explore'), 'utf8');
      await staleExplore();

      const result = await cli(dir, 'update');

      expect(result.exitCode).toBe(0);
      expect(readFileSync(globalSkill('openspec-explore'), 'utf8')).toBe(current);
    });

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      'updates a project with its own skills when the home folder cannot be written',
      async () => {
        await cli(await project('uses-global'), 'init', '--scope', 'global', '--tools', 'claude');
        const team = await project('team');
        await cli(team, 'init', '--scope', 'project', '--tools', 'claude');
        await fs.appendFile(globalSkill('openspec-propose'), '\nstale\n');
        const locked = path.join(home, '.agents', 'skills', 'openspec-propose');
        await fs.chmod(locked, 0o500);

        try {
          expect((await cli(team, 'update', '--force')).exitCode).toBe(0);
        } finally {
          await fs.chmod(locked, 0o700);
        }
      }
    );
  });
  describe('moving a project to the global skills', () => {
    it('does not clear global skills for a switch that cannot install any replacements', async () => {
      await cli(await project('first'), 'init', '--scope', 'global', '--tools', 'claude');
      const team = await project('team');
      await cli(team, 'init', '--scope', 'project', '--tools', 'claude');
      await fs.writeFile(path.join(team, 'openspec/config.yaml'), 'schema: spec-driven\n');
      await cli(team, 'config', 'set', 'workflows', '[]');
      await cli(team, 'config', 'set', 'profile', 'custom');
      const plan = JSON.parse((await cli(team, 'update', '--dry-run', '--json')).stdout);
      expect(plan.globalSkills).toBeUndefined();

      const result = await cli(team, 'init', '--scope', 'global');
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('openspec config profile');
      expect(await globalSkills()).toEqual(CORE_SKILLS);
      expect(existsSync(path.join(team, '.agents/skills/openspec-propose/SKILL.md'))).toBe(true);
    });

    it('previews an optional switch and refuses to overwrite edits in a script', async () => {
      await cli(await project('first'), 'init', '--scope', 'global', '--tools', 'claude');
      const team = await project('team');
      await cli(team, 'init', '--scope', 'project', '--tools', 'claude');
      const config = path.join(team, 'openspec/config.yaml');
      await fs.writeFile(config, 'schema: spec-driven\n');
      await cli(team, 'config', 'set', 'workflows', '["propose","explore","apply","update","sync","archive","verify"]');
      await cli(team, 'config', 'set', 'profile', 'custom');
      const skill = globalSkill('openspec-propose');
      const original = readFileSync(skill, 'utf8');
      await fs.appendFile(skill, '\nmy note');
      const local = path.join(team, '.agents/skills/openspec-propose/SKILL.md');
      const snapshot = () => [skill, local, config, globalLock()].map(file => readFileSync(file, 'utf8'));
      const before = snapshot();
      const plan = JSON.parse((await cli(team, 'update', '--dry-run', '--json')).stdout);
      expect(plan.asks).toBe(true);
      expect(plan.globalSkills.write).toBe('possible');
      expect(plan.globalSkills.toolSelectionPending).toBeUndefined();
      expect((await cli(team, 'update', '--dry-run')).stdout).toContain('If you switch to global skills');
      expect(plan.globalSkills.changes).toContainEqual({
        path: '~/.agents/skills/openspec-propose/SKILL.md', action: 'update', edit: 'edited',
      });
      expect(plan.changes.some((file: { path: string }) => file.path.startsWith('~/'))).toBe(false);
      expect(JSON.parse((await cli(team, 'update', '--force', '--dry-run', '--json')).stdout).globalSkills).toBeUndefined();
      const result = await cli(team, 'init', '--scope', 'global', '--tools', 'claude');
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('~/.agents/skills/openspec-propose/SKILL.md');
      expect(result.stderr).toContain('This project kept its own skills');
      expect(snapshot()).toEqual(before);
      expect((await cli(team, 'update')).exitCode).toBe(0);
      expect(existsSync(path.join(team, '.agents/skills/openspec-verify-change/SKILL.md'))).toBe(true);
      expect(existsSync(globalSkill('openspec-verify-change'))).toBe(false);
      expect(snapshot()).toEqual(before);
      expect((await cli(team, 'update', '--force')).exitCode).toBe(0);
      expect(snapshot()).toEqual(before);

      const extra = path.join(home, '.agents/skills/openspec-explore/notes.md');
      await fs.writeFile(extra, 'mine');
      expect((await cli(team, 'init', '--scope', 'global', '--tools', 'claude', '--force')).exitCode).toBe(0);
      expect(readFileSync(skill, 'utf8')).toBe(original);
      expect(existsSync(local)).toBe(false);
      expect(readFileSync(extra, 'utf8')).toBe('mine');
    });

    it('protects unverified references and personal files lost with a skill folder', async () => {
      await cli(await project('first'), 'init', '--scope', 'global', '--tools', 'claude');
      const team = await project('team');
      await cli(team, 'init', '--scope', 'project', '--tools', 'claude');
      const reference = path.join(home, '.agents/skills/openspec/references/answers.md');
      const extra = path.join(home, '.agents/skills/openspec/notes.md');
      await fs.appendFile(reference, '\nmy note');
      await fs.writeFile(extra, 'mine');
      await fs.rm(globalLock());
      const plan = JSON.parse((await cli(home, 'update', '--dry-run', '--json')).stdout);
      expect(plan.globalSkills.changes).toEqual(expect.arrayContaining([
        { path: '~/.agents/skills/openspec/references/answers.md', action: 'update', edit: 'unknown' },
        { path: '~/.agents/skills/openspec/notes.md', action: 'delete', edit: 'unknown' },
      ]));
      const result = await cli(team, 'init', '--scope', 'global');
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('references/answers.md');
      expect(result.stderr).toContain('notes.md');
      expect(readFileSync(reference, 'utf8')).toContain('my note');
      expect(readFileSync(extra, 'utf8')).toBe('mine');
      expect(existsSync(path.join(team, '.agents/skills/openspec/SKILL.md'))).toBe(true);

      const forced = JSON.parse((await cli(home, 'update', '--dry-run', '--json', '--force')).stdout);
      expect(forced.globalSkills.write).toBe('definite');
      expect(forced.globalSkills.changes).toEqual(expect.arrayContaining(plan.globalSkills.changes));
      expect(readFileSync(extra, 'utf8')).toBe('mine');
      expect((await cli(home, 'update', '--force')).exitCode).toBe(0);
      expect(existsSync(extra)).toBe(false);
      expect(readFileSync(reference, 'utf8')).not.toContain('my note');
    });

    it('removes the project copies and installs the global ones', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');

      const result = await cli(dir, 'init', '--scope', 'global');

      expect(result.exitCode).toBe(0);
      expect(await entries(dir)).toEqual(['openspec']);
      expect(await globalSkills()).toEqual(CORE_SKILLS);
      // The next update treats it as a project that uses the global skills.
      const update = await cli(dir, 'update');
      expect(update.stdout).not.toContain('No configured tools found');
      expect(await entries(dir)).toEqual(['openspec']);
    });

    it('keeps the project skills when the global install fails', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');
      await fs.mkdir(path.join(home, '.agents'), { recursive: true });
      await fs.writeFile(path.join(home, '.agents', 'skills'), 'not a folder');

      const result = await cli(dir, 'init', '--scope', 'global');

      expect(result.exitCode).toBe(1);
      expect(result.stdout).not.toContain('for every project on this machine');
      expect(existsSync(path.join(dir, '.agents', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);

      // Once the home folder is fixed, the same command finishes the move.
      await fs.rm(path.join(home, '.agents', 'skills'));
      const again = await cli(dir, 'init', '--scope', 'global');
      expect(again.exitCode).toBe(0);
      expect(await entries(dir)).toEqual(['openspec']);
    });

    it("links the moved project's tools, even when the machine was set up for another tool", async () => {
      await cli(await project('first'), 'init', '--scope', 'global', '--tools', 'codex');
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');

      const result = await cli(dir, 'init', '--scope', 'global');

      expect(result.exitCode).toBe(0);
      expect(await entries(dir)).toEqual(['openspec']);
      expect(existsSync(path.join(home, '.claude', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
    });

    it('keeps Copilot and project skills when one of the requested global targets fails, and retries', async () => {
      // An existing install must survive failure to add Claude's folder.
      await cli(await project('existing'), 'init', '--scope', 'global', '--tools', 'codex');
      const dir = await project('partial');
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude,github-copilot', '--copilot-cloud');
      const files = ['openspec/config.yaml', '.github/workflows/copilot-setup-steps.yml', '.github/agents/openspec.agent.md',
        '.agents/skills/.openspec-target', ...CORE_SKILLS.map(name => `.agents/skills/${name}/SKILL.md`)];
      const before = files.map(file => readFileSync(path.join(dir, file), 'utf8'));
      await fs.mkdir(path.join(home, '.claude'));
      const blocked = path.join(home, '.claude', 'skills');
      await fs.writeFile(blocked, 'not a folder');
      const failed = await cli(dir, 'init', '--scope', 'global', '--no-copilot-cloud');
      expect(failed.exitCode).toBe(1);
      expect(files.map(file => readFileSync(path.join(dir, file), 'utf8'))).toEqual(before);
      expect(await globalSkills()).toEqual(CORE_SKILLS);
      await fs.rm(blocked);
      const retried = await cli(dir, 'init', '--scope', 'global', '--no-copilot-cloud');
      expect(retried.exitCode, retried.stderr).toBe(0);
      expect(existsSync(path.join(dir, '.agents/skills'))).toBe(false);
      expect(readFileSync(path.join(dir, 'openspec/config.yaml'), 'utf8')).toContain('cloudAgent: false');
    });

    it('refuses to move a project that has the Copilot cloud files, unless they are turned off', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'project', '--tools', 'github-copilot', '--copilot-cloud');

      const refused = await cli(dir, 'init', '--scope', 'global');
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toContain('This project has the GitHub Copilot cloud files set up');
      expect(existsSync(path.join(dir, '.agents', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
      expect(await globalSkills()).toEqual([]);

      const moved = await cli(dir, 'init', '--scope', 'global', '--no-copilot-cloud');
      expect(moved.exitCode).toBe(0);
      expect(existsSync(path.join(dir, '.agents'))).toBe(false);
      expect(existsSync(path.join(dir, '.github', 'workflows', 'copilot-setup-steps.yml'))).toBe(false);
      expect(await globalSkills()).toEqual(CORE_SKILLS);
    });

    it.skipIf(process.platform === 'win32')('stops the move when the Copilot cloud files cannot be removed', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'project', '--tools', 'github-copilot', '--copilot-cloud');
      const workflows = path.join(dir, '.github', 'agents');
      await fs.chmod(workflows, 0o555);
      let result;
      try {
        result = await cli(dir, 'init', '--scope', 'global', '--no-copilot-cloud');
      } finally {
        await fs.chmod(workflows, 0o755);
      }

      expect(result.exitCode).toBe(1);
      expect(existsSync(path.join(dir, '.agents', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
      expect(existsSync(path.join(workflows, 'openspec.agent.md'))).toBe(true);
      expect(existsSync(path.join(dir, '.github/workflows/copilot-setup-steps.yml'))).toBe(true);
      expect(readFileSync(path.join(dir, 'openspec/config.yaml'), 'utf8')).toContain('cloudAgent: true');
      expect(await globalSkills()).toEqual(CORE_SKILLS);
      expect((await cli(dir, 'init', '--scope', 'global', '--no-copilot-cloud')).exitCode).toBe(0);
      expect(readFileSync(path.join(dir, 'openspec/config.yaml'), 'utf8')).toContain('cloudAgent: false');
    });

    it('removes the command files 1.x wrote as well', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');
      const commands = generateCommands(getCommandContents(['propose', 'apply']), CommandAdapterRegistry.get('claude')!);
      for (const command of commands) {
        await fs.mkdir(path.dirname(path.join(dir, command.path)), { recursive: true });
        await fs.writeFile(path.join(dir, command.path), command.fileContent);
      }

      const result = await cli(dir, 'init', '--scope', 'global');

      expect(result.exitCode).toBe(0);
      expect(await entries(dir)).toEqual(['openspec']);
    });

    it('stops before removing anything when a command file was edited', async () => {
      const dir = await project('app');
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');
      const [command] = generateCommands(getCommandContents(['propose']), CommandAdapterRegistry.get('claude')!);
      await fs.mkdir(path.dirname(path.join(dir, command.path)), { recursive: true });
      await fs.writeFile(path.join(dir, command.path), `${command.fileContent}\nmy own step\n`);

      const result = await cli(dir, 'init', '--scope', 'global');

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(command.path.split(path.sep).join('/'));
      expect(existsSync(path.join(dir, '.agents', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
      expect(await globalSkills()).toEqual([]);
    });
  });
});
