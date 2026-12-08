import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import { InitCommand } from '../../src/core/init.js';
import { getGlobalConfigPath } from '../../src/core/global-config.js';

const { upgrade } = vi.hoisted(() => ({ upgrade: { checks: 0, offers: 0 } }));

// A newer CLI is out, and this install can upgrade itself.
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
      upgrade.offers++;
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
 * `asks` covers the project's questions. The CLI's offer to upgrade itself
 * sits outside it: a dry run makes no version check, so it cannot foresee
 * the offer. These run the real `update` action at a (mocked) terminal with
 * a newer CLI available, to hold that boundary.
 */
describe('openspec update: asks and the CLI upgrade offer', () => {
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
    upgrade.offers = 0;
    stdout = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      stdout.push(args.join(' '));
    });

    // An ordinary project: it has said where its skills live, so update has
    // nothing of its own to ask.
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

  it('reports asks: false without checking for a newer CLI', async () => {
    await update('--dry-run', '--json');

    expect(JSON.parse(stdout.join('\n')).asks).toBe(false);
    expect(upgrade).toEqual({ checks: 0, offers: 0 });
  });

  it.each([{ flags: [] }, { flags: ['--force'] }])(
    'leaves the upgrade offer out of asks: the real update with $flags still makes it',
    async ({ flags }) => {
      await update(...flags, '--dry-run', '--json');
      expect(JSON.parse(stdout.join('\n')).asks).toBe(false);
      expect(upgrade.offers).toBe(0);

      await update(...flags);
      expect(upgrade.offers).toBe(1);
    }
  );
});
