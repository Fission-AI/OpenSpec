import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import { UpdateCommand } from '../../src/core/update.js';
import { InitCommand } from '../../src/core/init.js';
import { getGlobalConfigPath } from '../../src/core/global-config.js';
import { CommandAdapterRegistry, generateCommands } from '../../src/core/command-generation/index.js';
import { getCommandContents } from '../../src/core/shared/skill-generation.js';
import { releasedCodexPrompt } from '../helpers/released-codex-prompt.js';

const { prompts, terminal } = vi.hoisted(() => ({
  prompts: { asked: 0 },
  terminal: { interactive: false },
}));

// Counts every prompt and gives the answer that changes least.
vi.mock('@inquirer/prompts', () => ({
  confirm: async () => {
    prompts.asked++;
    return false;
  },
  select: async () => {
    prompts.asked++;
    return 'project';
  },
}));

vi.mock('../../src/prompts/searchable-multi-select.js', () => ({
  searchableMultiSelect: async () => {
    prompts.asked++;
    return [];
  },
}));

vi.mock('../../src/utils/interactive.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/interactive.js')>();
  return { ...actual, isInteractive: () => terminal.interactive };
});

/**
 * `asks` in the dry-run plan: whether an interactive update would prompt the
 * user. Each case compares it with the prompts the real update shows in a
 * mocked terminal.
 */
describe('openspec update --dry-run: asks', () => {
  let testDir: string;
  let originalEnv: NodeJS.ProcessEnv;

  beforeEach(async () => {
    originalEnv = { ...process.env };
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-dry-run-asks-'));
    process.env.CODEX_HOME = path.join(testDir, 'codex-home');
    process.env.HOME = path.join(testDir, 'home');
    process.env.USERPROFILE = path.join(testDir, 'home');
    process.env.XDG_CONFIG_HOME = path.join(testDir, 'xdg-config');
    const configPath = getGlobalConfigPath();
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, JSON.stringify({ profile: 'core', delivery: 'both' }));
    terminal.interactive = false;
    vi.spyOn(console, 'log').mockImplementation(() => {});

    // A machine preference installs project skills without making a choice for the team.
    process.env.OPENSPEC_SKILLS_SCOPE = 'project';
    await new InitCommand({ tools: 'claude', force: true }).execute(testDir);
    delete process.env.OPENSPEC_SKILLS_SCOPE;
  });

  afterEach(async () => {
    process.env = originalEnv;
    vi.restoreAllMocks();
    await fs.rm(testDir, { recursive: true, force: true });
  });

  /** Records where the project's skills live, so update does not prompt for it. */
  async function keepSkillsInProject(): Promise<void> {
    await fs.appendFile(path.join(testDir, 'openspec', 'config.yaml'), 'skillsScope: project\n');
  }

  /** A pre-opsx command file the user has edited: update removes it only on a yes. */
  async function editedLegacyCommand(): Promise<void> {
    await fs.mkdir(path.join(testDir, '.cursor', 'commands'), { recursive: true });
    await fs.writeFile(path.join(testDir, '.cursor', 'commands', 'openspec-proposal.md'), 'mine\n');
  }

  /** The command files a 1.x release generated, untouched. */
  async function released1xCommands(toolId: string, root?: { from: string; to: string }): Promise<void> {
    const workflows = ['propose', 'explore', 'apply', 'update', 'sync', 'archive'];
    const adapter = CommandAdapterRegistry.get(toolId)!;
    for (const cmd of generateCommands(getCommandContents(workflows), adapter)) {
      const file = path.join(testDir, root ? cmd.path.replace(root.from, root.to) : cmd.path);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, cmd.fileContent);
    }
  }

  /** `asks` from a non-interactive dry run, then the prompts an interactive update shows. */
  async function asksAndPrompts(options: { force?: boolean } = {}) {
    const plan = await new UpdateCommand({ ...options, dryRun: true }).plan(testDir);
    expect(prompts.asked).toBe(0);

    terminal.interactive = true;
    await new UpdateCommand(options).execute(testDir);
    return { asks: plan.asks, prompts: prompts.asked };
  }

  beforeEach(() => {
    prompts.asked = 0;
  });

  it('is false for an ordinary refresh', async () => {
    await keepSkillsInProject();

    expect(await asksAndPrompts()).toEqual({ asks: false, prompts: 0 });
  });

  it('is true when update prompts for where the project keeps its skills', async () => {
    expect(await asksAndPrompts()).toEqual({ asks: true, prompts: 1 });
  });

  it('is true when update prompts to set up skills for this machine', async () => {
    await fs.rm(path.join(testDir, '.agents'), { recursive: true, force: true });
    await fs.rm(path.join(testDir, '.claude'), { recursive: true, force: true });

    expect(await asksAndPrompts()).toEqual({ asks: true, prompts: 1 });
  });

  it('is true when update prompts before cleaning up legacy files', async () => {
    await keepSkillsInProject();
    await editedLegacyCommand();

    expect(await asksAndPrompts()).toEqual({ asks: true, prompts: 1 });
  });

  it('is false when the legacy files are unchanged output of an earlier release', async () => {
    await keepSkillsInProject();
    await released1xCommands('claude');

    expect(await asksAndPrompts()).toEqual({ asks: false, prompts: 0 });
  });

  it('is true when that cleanup includes prompt files in the home folder', async () => {
    await keepSkillsInProject();
    await released1xCommands('claude');
    const promptDir = path.join(process.env.CODEX_HOME!, 'prompts');
    await fs.mkdir(promptDir, { recursive: true });
    await fs.writeFile(path.join(promptDir, 'opsx-archive.md'), releasedCodexPrompt('opsx-archive.md'));

    expect(await asksAndPrompts()).toEqual({ asks: true, prompts: 1 });
  });

  it('is true when update prompts before moving files out of a renamed tool directory', async () => {
    await keepSkillsInProject();
    await released1xCommands('devin', { from: '.devin', to: '.windsurf' });

    const { asks, prompts: shown } = await asksAndPrompts();
    expect(asks).toBe(true);
    expect(shown).toBeGreaterThan(0);
  });

  it('is false with --force, which skips prompts', async () => {
    await editedLegacyCommand();

    expect(await asksAndPrompts({ force: true })).toEqual({ asks: false, prompts: 0 });
  });
});
