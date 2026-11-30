import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  getCommandContents,
  getSkillTemplates,
} from '../../../src/core/shared/skill-generation.js';
import {
  getApplyChangeSkillTemplate,
  getOpsxApplyCommandTemplate,
  getOpsxUpdateCommandTemplate,
  getUpdateChangeSkillTemplate,
} from '../../../src/core/templates/skill-templates.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SKILLS_ROOT = join(REPO_ROOT, 'skills');

const NEUTRAL_ARCHIVE_HANDOFF = 'Review the completed work, then ask to archive this change.';

function runnableArchiveLines(text: string): string[] {
  return text.split('\n').filter((line) => {
    const bare = line
      .trimStart()
      .replace(/^(?:[-*+]|\d+\.)[ \t]+/, '')
      .replace(/^\$[ \t]+/, '');
    const tokens = bare.split(/\s+/).filter(Boolean);
    if (tokens[0] !== 'openspec') return false;
    const archiveAt = tokens.indexOf('archive');
    if (archiveAt < 1) return false;
    return tokens
      .slice(1, archiveAt)
      .every((token, i, before) => token.startsWith('-') || !!before[i - 1]?.startsWith('-'));
  });
}

function listCommittedSkillFiles(): Array<{ relPath: string; content: string }> {
  const entries = readdirSync(SKILLS_ROOT, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => {
      const fullPath = join(entry.parentPath, entry.name);
      const relPath = relative(SKILLS_ROOT, fullPath).split(sep).join('/');
      return { relPath, content: readFileSync(fullPath, 'utf-8') };
    })
    .filter(({ relPath }) => relPath !== 'README.md')
    .sort((a, b) => a.relPath.localeCompare(b.relPath));
}

describe('archive handoff consistency across workflows and generated skills', () => {
  it('uses the shared neutral archive handoff in both apply and update workflows (#2322)', () => {
    const variants: Array<[string, string]> = [
      ['openspec-apply-change template', getApplyChangeSkillTemplate().instructions],
      ['OPSX: Apply command', getOpsxApplyCommandTemplate().content],
      ['openspec-update-change template', getUpdateChangeSkillTemplate().instructions],
      ['OPSX: Update command', getOpsxUpdateCommandTemplate().content],
      [
        'committed skills/openspec-apply-change/SKILL.md',
        readFileSync(join(SKILLS_ROOT, 'openspec-apply-change', 'SKILL.md'), 'utf-8'),
      ],
      [
        'committed skills/openspec-update-change/SKILL.md',
        readFileSync(join(SKILLS_ROOT, 'openspec-update-change', 'SKILL.md'), 'utf-8'),
      ],
    ];

    for (const [label, body] of variants) {
      expect(body, label).toContain(NEUTRAL_ARCHIVE_HANDOFF);
      expect(body, label).not.toContain('openspec archive');
    }
  });

  it('never recommends or invokes openspec archive outside onboard and the router CLI fallback', () => {
    const templateEntries: Array<[string, string]> = [
      ...getSkillTemplates()
        .filter(({ workflowId }) => workflowId !== 'onboard')
        .flatMap(({ dirName, template }) => [
          [`template:${dirName}/SKILL.md`, template.instructions] as [string, string],
          ...Object.entries(template.references ?? {})
            .filter(([refName]) => !(dirName === 'openspec' && refName === 'without-skills.md'))
            .map(([refName, refBody]) => [`template:${dirName}/references/${refName}`, refBody] as [string, string]),
        ]),
      ...getCommandContents()
        .filter(({ id }) => id !== 'onboard')
        .map(({ id, body }) => [`command:${id}`, body] as [string, string]),
      ...listCommittedSkillFiles()
        .filter(
          ({ relPath }) =>
            relPath !== 'openspec-onboard/SKILL.md' &&
            relPath !== 'openspec/references/without-skills.md'
        )
        .map(({ relPath, content }) => [`committed:${relPath}`, content] as [string, string]),
    ];

    expect(templateEntries.length).toBeGreaterThan(0);

    for (const [label, body] of templateEntries) {
      expect(body, label).not.toContain('openspec archive "<name>"');
      expect(body, label).not.toContain('openspec archive <');
      expect(body, label).not.toContain('suggest archiving with `openspec archive');
      expect(runnableArchiveLines(body), label).toEqual([]);
    }
  });
});
