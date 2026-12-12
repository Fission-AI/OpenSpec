import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatProjectMdMigrationHint } from '../src/core/legacy-cleanup.js';
import { CORE_WORKFLOWS } from '../src/core/profiles.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UPGRADE = fs.readFileSync(
  path.join(REPO_ROOT, 'docs-lab', 'help', 'upgrade-to-2.md'),
  'utf-8'
);
const PROFILES = fs.readFileSync(
  path.join(REPO_ROOT, 'docs-lab', 'customize', 'profiles.md'),
  'utf-8'
);
const CORE_SECTION = PROFILES.split('## The core set')[1].split(
  '## Expanding the set: optional workflows'
)[0];

describe('setup and upgrade documentation', () => {
  it('matches the AI-assisted project.md migration guidance', () => {
    const hint = formatProjectMdMigrationHint();
    const claims = [
      'Review openspec/project.md and migrate its useful content to',
      'Keep context concise',
      'only project-wide',
      'artifact creation, apply, and archive',
      'rules for the matching artifacts',
      'matching operations entry',
      'Leave out generic',
      'outdated, or verbose material',
      'Do not delete project.md',
    ];

    expect(UPGRADE).toContain('Init does not copy legacy `openspec/project.md`');
    for (const claim of claims) {
      expect(hint).toContain(claim);
      expect(UPGRADE).toContain(claim);
    }
    expect(hint).toContain('Review config.yaml, then delete project.md when ready.');
    expect(UPGRADE).toContain('Review `config.yaml`, then delete `project.md` when ready.');
  });

  it('lists every workflow in the core profile', () => {
    for (const workflow of CORE_WORKFLOWS) {
      expect(CORE_SECTION).toContain(`\`${workflow}\``);
    }
  });
});
