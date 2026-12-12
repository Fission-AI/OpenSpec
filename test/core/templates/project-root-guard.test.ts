import { describe, expect, it } from 'vitest';

import {
  PROJECT_ROOT_GUARD,
  ROUTER_PROJECT_ROOT_GUARD,
} from '../../../src/core/templates/workflows/project-root.js';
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
  const guardFor = (workflowId: string) =>
    workflowId === 'router' ? ROUTER_PROJECT_ROOT_GUARD : PROJECT_ROOT_GUARD;

  it('warns about an uninitialized project in every deployed skill including the router', () => {
    for (const { template, dirName, workflowId } of getSkillTemplates()) {
      const content = generateSkillContent(template, 'PARITY-BASELINE');
      expect(content, dirName).toContain(guardFor(workflowId));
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
