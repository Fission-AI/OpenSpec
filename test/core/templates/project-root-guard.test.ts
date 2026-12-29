import { describe, expect, it } from 'vitest';

import {
  PROJECT_ROOT_GUARD,
  ROUTER_PROJECT_ROOT_GUARD,
} from '../../../src/core/templates/workflows/project-root.js';
import { EXPLORE_PROJECT_CHECK } from '../../../src/core/templates/workflows/explore.js';
import { APPLY_PROJECT_CHECK } from '../../../src/core/templates/workflows/apply-change.js';
import { SYNC_PROJECT_CHECK } from '../../../src/core/templates/workflows/sync-specs.js';
import { ARCHIVE_PROJECT_CHECK } from '../../../src/core/templates/workflows/archive-change.js';
import { VERIFY_PROJECT_CHECK } from '../../../src/core/templates/workflows/verify-change.js';
import { BULK_ARCHIVE_PROJECT_CHECK } from '../../../src/core/templates/workflows/bulk-archive-change.js';
import {
  generateSkillContent,
  getSkillTemplates,
} from '../../../src/core/shared/skill-generation.js';

/**
 * Regression coverage for #1645 and #2363.
 *
 * Skills are installed once per machine and offered in every repository,
 * including ones that never ran `openspec init`. Nothing in the CLI stops the
 * workflow there - `openspec new change` falls back to an implicit root and
 * creates `openspec/` wherever the agent is standing - so the guard has to
 * live in the instructions themselves, in every workflow and in the router
 * skill.
 */
describe('project root guard', () => {
  // Explore states the check in its own words and keeps the no-root
  // instructions in references/project-recovery.md. Propose uses Explore's
  // check and keeps the rest of the shared guard in its own reference.
  // Apply keeps the shared check's first paragraph and moves the rest to
  // references/project-recovery.md.
  // Update uses Explore's check, as Propose does.
  // Sync has its own one-sentence check, in Explore's shape: it names the one
  // thing Sync writes, a main spec.
  // Archive has its own check in the same shape: it names the two things
  // Archive writes, a main spec and the change's folder.
  // Verify has its own check in the same shape. It writes nothing, so it
  // says "Before verifying".
  // Bulk archive has Archive's check with "a change" for "the change".
  const guardFor = (workflowId: string) => {
    if (workflowId === 'router') return ROUTER_PROJECT_ROOT_GUARD;
    if (workflowId === 'explore') return EXPLORE_PROJECT_CHECK;
    if (workflowId === 'propose') return EXPLORE_PROJECT_CHECK;
    if (workflowId === 'apply') return APPLY_PROJECT_CHECK;
    if (workflowId === 'update') return EXPLORE_PROJECT_CHECK;
    if (workflowId === 'sync') return SYNC_PROJECT_CHECK;
    if (workflowId === 'archive') return ARCHIVE_PROJECT_CHECK;
    if (workflowId === 'verify') return VERIFY_PROJECT_CHECK;
    if (workflowId === 'bulk-archive') return BULK_ARCHIVE_PROJECT_CHECK;
    return PROJECT_ROOT_GUARD;
  };

  it('warns about an uninitialized project in every deployed skill including the router', () => {
    for (const { template, dirName, workflowId } of getSkillTemplates()) {
      const content = generateSkillContent(template, 'PARITY-BASELINE');
      expect(content, dirName).toContain(guardFor(workflowId));
    }

    const explore = getSkillTemplates().find(({ workflowId }) => workflowId === 'explore')!.template;
    const recovery = explore.references?.['project-recovery.md'] ?? '';
    expect(EXPLORE_PROJECT_CHECK).toContain('references/project-recovery.md');
    for (const part of ['**Auto-selected**', '**Explicit OpenSpec request**', 'never create the root as a side effect']) {
      expect(recovery, part).toContain(part);
    }

    // Apply's check and its reference together still carry the whole shared guard.
    const apply = getSkillTemplates().find(({ workflowId }) => workflowId === 'apply')!.template;
    const applyRecovery = apply.references?.['project-recovery.md'] ?? '';
    expect(APPLY_PROJECT_CHECK).toContain('references/project-recovery.md');
    for (const paragraph of PROJECT_ROOT_GUARD.split('\n\n')) {
      expect(`${APPLY_PROJECT_CHECK}\n\n${applyRecovery}`, paragraph).toContain(paragraph);
    }

    // Propose uses Explore's check. Its reference carries the shared guard's
    // other paragraphs, word for word.
    const propose = getSkillTemplates().find(({ workflowId }) => workflowId === 'propose')!.template;
    const proposeRecovery = propose.references?.['project-recovery.md'] ?? '';
    for (const paragraph of PROJECT_ROOT_GUARD.split('\n\n').slice(1)) {
      expect(proposeRecovery, paragraph).toContain(paragraph);
    }

    // Update splits the shared guard the same way as Propose.
    const update = getSkillTemplates().find(({ workflowId }) => workflowId === 'update')!.template;
    const updateRecovery = update.references?.['project-recovery.md'] ?? '';
    for (const paragraph of PROJECT_ROOT_GUARD.split('\n\n').slice(1)) {
      expect(updateRecovery, paragraph).toContain(paragraph);
    }

    // Sync splits the shared guard the same way as Propose and Update.
    const sync = getSkillTemplates().find(({ workflowId }) => workflowId === 'sync')!.template;
    const syncRecovery = sync.references?.['project-recovery.md'] ?? '';
    expect(SYNC_PROJECT_CHECK).toContain('references/project-recovery.md');
    for (const paragraph of PROJECT_ROOT_GUARD.split('\n\n').slice(1)) {
      expect(syncRecovery, paragraph).toContain(paragraph);
    }

    // Archive splits the shared guard the same way as Propose, Update and Sync.
    const archive = getSkillTemplates().find(({ workflowId }) => workflowId === 'archive')!.template;
    const archiveRecovery = archive.references?.['project-recovery.md'] ?? '';
    expect(ARCHIVE_PROJECT_CHECK).toContain('references/project-recovery.md');
    for (const paragraph of PROJECT_ROOT_GUARD.split('\n\n').slice(1)) {
      expect(archiveRecovery, paragraph).toContain(paragraph);
    }

    // Verify splits the shared guard the same way as Propose, Update and Sync.
    const verify = getSkillTemplates().find(({ workflowId }) => workflowId === 'verify')!.template;
    const verifyRecovery = verify.references?.['project-recovery.md'] ?? '';
    expect(VERIFY_PROJECT_CHECK).toContain('references/project-recovery.md');
    for (const paragraph of PROJECT_ROOT_GUARD.split('\n\n').slice(1)) {
      expect(verifyRecovery, paragraph).toContain(paragraph);
    }

    // Bulk archive splits the shared guard the same way as Propose, Update and Sync.
    const bulkArchive = getSkillTemplates().find(({ workflowId }) => workflowId === 'bulk-archive')!.template;
    const bulkArchiveRecovery = bulkArchive.references?.['project-recovery.md'] ?? '';
    expect(BULK_ARCHIVE_PROJECT_CHECK).toContain('references/project-recovery.md');
    for (const paragraph of PROJECT_ROOT_GUARD.split('\n\n').slice(1)) {
      expect(bulkArchiveRecovery, paragraph).toContain(paragraph);
    }
  });

  it('checks the project root before routing to references or picking a skill (#2363)', () => {
    const { template } = getSkillTemplates().find(({ workflowId }) => workflowId === 'router')!;
    const { instructions, references } = template;
    const guardStart = instructions.indexOf(ROUTER_PROJECT_ROOT_GUARD);
    const guardEnd = guardStart + ROUTER_PROJECT_ROOT_GUARD.length;
    const pickSkillStart = instructions.indexOf('**Pick the skill**');
    expect(guardStart).toBeGreaterThanOrEqual(0);
    expect(guardEnd).toBeLessThan(pickSkillStart);
    const routes = instructions.slice(guardEnd, pickSkillStart);
    for (const file of Object.keys(references ?? {})) {
      expect(routes).toContain(`references/${file}`);
    }
  });

  // A guard printed after the workflow has already scaffolded a change is no
  // guard at all, so nothing that runs a command or writes an artifact may
  // appear before it. Asserting on the text *preceding* the guard catches a
  // stray write wherever it sits - inside a fence or in bare prose - which
  // looking only at the first fenced block would miss.
  it('precedes every command block and write instruction it guards', () => {
    const writeMarkers = [
      '```', // any command block, whatever the language tag
      'openspec new change',
      'openspec archive',
      'openspec sync',
      'openspec instructions',
      'openspec validate',
    ];

    for (const { template, dirName, workflowId } of getSkillTemplates()) {
      const body = generateSkillContent(template, 'PARITY-BASELINE');
      const guardStart = body.indexOf(guardFor(workflowId));
      expect(guardStart, dirName).toBeGreaterThanOrEqual(0);

      // A skill's YAML frontmatter is metadata a host reads to pick the skill,
      // not instructions the agent runs, so a description may quote a command
      // name without running it. Only the body after the frontmatter is guarded.
      const frontmatter = /^---\n[\s\S]*?\n---\n/.exec(body)?.[0] ?? '';
      const beforeGuard = body.slice(frontmatter.length, guardStart);
      for (const marker of writeMarkers) {
        expect(beforeGuard, `${dirName} runs "${marker}" before the project check`).not.toContain(
          marker
        );
      }
    }
  });
});
