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

// Every question is counted and answered the way that changes least.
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
 * `asks` in the dry-run plan: whether the same update, run at a terminal,
 * would put at least one question to the user. Each case is checked against
 * the real update at a (mocked) terminal, so the two cannot drift apart.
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
    delete process.env.OPENSPEC_SKILLS_SCOPE;
    const configPath = getGlobalConfigPath();
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, JSON.stringify({ profile: 'core', delivery: 'both' }));
    terminal.interactive = false;
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await new InitCommand({ tools: 'claude', scope: 'project', force: true }).execute(testDir);
  });

  afterEach(async () => {
    process.env = originalEnv;
    vi.restoreAllMocks();
    await fs.rm(testDir, { recursive: true, force: true });
  });

  /** The project has answered where its skills live, so update has nothing to ask about that. */
  async function keepSkillsInProject(): Promise<void> {
    await fs.appendFile(path.join(testDir, 'openspec', 'config.yaml'), 'skillsScope: project\n');
  }

  /** A pre-opsx command file the user has edited: update cleans it up only on a yes. */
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

  /** The dry run's answer off a terminal, then how many questions the real update asks at one. */
  async function asksAndQuestions(options: { force?: boolean } = {}) {
    const plan = await new UpdateCommand({ ...options, dryRun: true }).plan(testDir);
    expect(prompts.asked).toBe(0);

    terminal.interactive = true;
    await new UpdateCommand(options).execute(testDir);
    return { asks: plan.asks, questions: prompts.asked };
  }

  beforeEach(() => {
    prompts.asked = 0;
  });

  it('is false for an ordinary refresh', async () => {
    await keepSkillsInProject();

    expect(await asksAndQuestions()).toEqual({ asks: false, questions: 0 });
  });

  it('is true when update asks where the project keeps its skills', async () => {
    expect(await asksAndQuestions()).toEqual({ asks: true, questions: 1 });
  });

  it('is true when update offers to set up skills for this machine', async () => {
    await fs.rm(path.join(testDir, '.agents'), { recursive: true, force: true });
    await fs.rm(path.join(testDir, '.claude'), { recursive: true, force: true });

    expect(await asksAndQuestions()).toEqual({ asks: true, questions: 1 });
  });

  it('is true when legacy files need a yes to clean up', async () => {
    await keepSkillsInProject();
    await editedLegacyCommand();

    expect(await asksAndQuestions()).toEqual({ asks: true, questions: 1 });
  });

  it('is false when the legacy files are unchanged output of an earlier release', async () => {
    await keepSkillsInProject();
    await released1xCommands('claude');

    expect(await asksAndQuestions()).toEqual({ asks: false, questions: 0 });
  });

  it('is true when prompts in the home folder join that cleanup', async () => {
    await keepSkillsInProject();
    await released1xCommands('claude');
    const promptDir = path.join(process.env.CODEX_HOME!, 'prompts');
    await fs.mkdir(promptDir, { recursive: true });
    await fs.writeFile(path.join(promptDir, 'opsx-archive.md'), releasedCodexPrompt('opsx-archive.md'));

    expect(await asksAndQuestions()).toEqual({ asks: true, questions: 1 });
  });

  it('is true when a move out of a renamed tool directory needs consent', async () => {
    await keepSkillsInProject();
    await released1xCommands('devin', { from: '.devin', to: '.windsurf' });

    const { asks, questions } = await asksAndQuestions();
    expect(asks).toBe(true);
    expect(questions).toBeGreaterThan(0);
  });

  it('is false with --force, which answers every question', async () => {
    await editedLegacyCommand();

    expect(await asksAndQuestions({ force: true })).toEqual({ asks: false, questions: 0 });
  });
});
