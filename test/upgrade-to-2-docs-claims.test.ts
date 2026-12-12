import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WORKFLOW_TO_SKILL_DIR } from '../src/core/profile-sync-drift.js';
import { DELIVERY_RETIRED_NOTE } from '../src/commands/config.js';
import { ALL_WORKFLOWS } from '../src/core/profiles.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...segments: string[]) => fs.readFileSync(path.join(REPO_ROOT, ...segments), 'utf-8');
const UPGRADE = read('docs-lab', 'help', 'upgrade-to-2.md');

// The 2.0 docs and the CLI describe the same move to skills. Pin them to each
// other so neither can drift (#2022).
describe('OpenSpec 2.0 documentation', () => {
  it('maps every 1.x command to the skill that replaces it, by the real skill names', () => {
    for (const workflow of ALL_WORKFLOWS) {
      expect(UPGRADE, workflow).toContain(`| \`/opsx:${workflow}\` | \`${WORKFLOW_TO_SKILL_DIR[workflow]}\` |`);
    }
  });

  it('shows the note the CLI prints for the retired delivery setting', () => {
    expect(read('docs-lab', 'reference', 'cli.md')).toContain(DELIVERY_RETIRED_NOTE);
  });
});
