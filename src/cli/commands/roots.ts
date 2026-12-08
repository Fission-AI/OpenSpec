import { Command } from 'commander';
import { COMMAND_REGISTRY } from '../../core/completions/command-registry.js';
import type { RootsOptions } from '../../commands/roots.js';

export function registerRootsCommand(program: Command): void {
  const description =
    COMMAND_REGISTRY.find((entry) => entry.name === 'roots')?.description ??
    'Discover available OpenSpec roots across the current directory, stores, and Git worktrees';

  program
    .command('roots')
    .description(description)
    .option('--changes', 'Include active changes per root and worktree')
    .option('--specs', 'Include spec summaries per root')
    .option('--json', 'Output as JSON')
    .action(async (options: RootsOptions) => {
      const { rootsCommand } = await import('../../commands/roots.js');
      await rootsCommand(options);
    });
}
