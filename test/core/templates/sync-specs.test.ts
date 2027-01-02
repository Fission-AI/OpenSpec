import { describe, expect, it } from 'vitest';

import {
  getOpsxSyncCommandTemplate,
  getSyncSpecsSkillTemplate,
} from '../../../src/core/templates/skill-templates.js';

describe('sync specs templates', () => {
  it.each([
    ['skill', getSyncSpecsSkillTemplate().instructions],
    ['command', getOpsxSyncCommandTemplate().content],
  ])('%s asks before replacing an ADDED requirement that already exists (#2289)', (_, text) => {
    expect(text).not.toContain('treat as implicit MODIFIED');
    expect(text).toContain('keep anything only main spec has; if the two contradict, ask the user which version to keep');
  });
});
