import type { SkillTemplate } from '../../src/core/templates/types.js';

/** Everything a skill can tell the agent: its SKILL.md instructions and every reference file. */
export function skillText(template: SkillTemplate): string {
  return [template.instructions, ...Object.values(template.references ?? {})].join('\n\n');
}
