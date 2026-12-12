import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import { InitCommand } from '../../src/core/init.js';
import { getGlobalConfigPath } from '../../src/core/global-config.js';

const { upgrade } = vi.hoisted(() => ({ upgrade: { checks: 0, prompts: 0 } }));

// A newer CLI is available, and this install can upgrade itself.
vi.mock('../../src/core/version-check.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/version-check.js')>();
  return {
    ...actual,
    getInstallDir: () => '/usr/local/lib/node_modules/@fission-ai/openspec',
    isSourceCheckout: () => false,
    getAvailableCliUpdate: async () => {
      upgrade.checks++;
      return '99.0.0';
    },
    shouldOfferUpgrade: ({ interactive }: { interactive: boolean }) => interactive,
    displayCliUpdateNote: () => {},
    displayUpgradeCommand: () => {},
    offerCliUpgrade: async () => {
      upgrade.prompts++;
      return 'declined';
    },
  };
});

vi.mock('../../src/utils/interactive.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/interactive.js')>();
  return { ...actual, isInteractive: () => true };
});

vi.mock('../../src/telemetry/index.js', () => ({
  maybeShowTelemetryNotice: async () => {},
  trackCommand: async () => {},
  shutdown: async () => {},
}));

vi.mock('../../src/core/standalone-tip.js', () => ({ maybeShowStandaloneTip: async () => {} }));
vi.mock('../../src/core/completion-tip.js', () => ({ maybeShowCompletionTip: async () => {} }));

/**
 * `asks` excludes the CLI upgrade prompt: a dry run makes no version check.
 * Runs the real `update` action in a mocked terminal with a newer CLI
 * available.
 */
describe('openspec update: asks excludes the CLI upgrade prompt', () => {
  let testDir: string;
  let originalEnv: NodeJS.ProcessEnv;
  let stdout: string[];

  async function update(...flags: string[]): Promise<void> {
    const { program } = await import('../../src/cli/index.js');
    await program.parseAsync(['node', 'openspec', 'update', testDir, ...flags]);
  }

  beforeEach(async () => {
    originalEnv = { ...process.env };
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-update-asks-cli-'));
    process.env.CODEX_HOME = path.join(testDir, 'codex-home');
    process.env.HOME = path.join(testDir, 'home');
    process.env.USERPROFILE = path.join(testDir, 'home');
    process.env.XDG_CONFIG_HOME = path.join(testDir, 'xdg-config');
    delete process.env.OPENSPEC_SKILLS_SCOPE;
    const configPath = getGlobalConfigPath();
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, JSON.stringify({ profile: 'core', delivery: 'both' }));
    upgrade.checks = 0;
    upgrade.prompts = 0;
    stdout = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      stdout.push(args.join(' '));
    });

    // A project with no prompts of its own.
    await new InitCommand({ tools: 'claude', scope: 'project', force: true }).execute(testDir);
    await fs.appendFile(path.join(testDir, 'openspec', 'config.yaml'), 'skillsScope: project\n');
    stdout = [];
  });

  afterEach(async () => {
    process.env = originalEnv;
    process.exitCode = undefined;
    vi.restoreAllMocks();
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it.each([{ flags: [] }, { flags: ['--force'] }])(
    'reports asks: false with $flags, though the interactive update shows the prompt',
    async ({ flags }) => {
      await update(...flags, '--dry-run', '--json');
      expect(JSON.parse(stdout.join('\n')).asks).toBe(false);
      expect(upgrade).toEqual({ checks: 0, prompts: 0 });

      await update(...flags);
      expect(upgrade.prompts).toBe(1);
    }
  );
});
