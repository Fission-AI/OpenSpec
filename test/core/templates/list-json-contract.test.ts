import { skillText } from '../../helpers/skill-text.js';
import { describe, expect, it } from 'vitest';

import {
  getBulkArchiveChangeSkillTemplate,
  getContinueChangeSkillTemplate,
  getExploreSkillTemplate,
  getOpsxBulkArchiveCommandTemplate,
  getOpsxContinueCommandTemplate,
  getOpsxExploreCommandTemplate,
  getOpsxUpdateCommandTemplate,
  getUpdateChangeSkillTemplate,
} from '../../../src/core/templates/skill-templates.js';
import { getCommandTemplates, getSkillTemplates } from '../../../src/core/shared/skill-generation.js';

describe('workflow list --json field usage', () => {
  it('does not invent schema labels in update and continue pickers', () => {
    const bodies = [
      getUpdateChangeSkillTemplate().instructions,
      getOpsxUpdateCommandTemplate().content,
      getContinueChangeSkillTemplate().instructions,
      getOpsxContinueCommandTemplate().content,
    ];

    for (const body of bodies) {
      const picker = body.slice(body.indexOf('1. **Select the change**'), body.indexOf('2. **'));
      expect(picker).toContain('openspec list --json');
      expect(picker).toContain('- Change name');
      expect(picker).toContain('- Status');
      expect(picker).toContain('`lastModified`');
      expect(picker).not.toMatch(/schema/i);
      expect(picker).not.toContain('openspec status');

      const status = body.slice(body.indexOf('2. **'), body.indexOf('3. **'));
      expect(status).toContain('openspec status --change "<name>" --json');
      expect(status).toContain('`schemaName`');
    }
  });

  it('limits bulk archive selection to list fields', () => {
    const bodies = [
      getBulkArchiveChangeSkillTemplate().instructions,
      getOpsxBulkArchiveCommandTemplate().content,
    ];

    for (const body of bodies) {
      const picker = body.slice(body.indexOf('2. **'), body.indexOf('3. **'));
      expect(picker).toContain('Show each change name and task status from the list output');
      expect(picker).not.toMatch(/schema/i);
      expect(picker).not.toContain('openspec status');

      const status = body.slice(body.indexOf('3. **'), body.indexOf('4. **'));
      expect(status).toContain('openspec status --change "<name>" --json');
      expect(status).toContain('`schemaName`');
    }
  });

  it('does not claim explore receives schemas from list output', () => {
    const bodies = [
      skillText(getExploreSkillTemplate()),
      getOpsxExploreCommandTemplate().content,
    ];

    for (const body of bodies) {
      expect(body).toContain('Run `openspec list --json` to find active changes, task status, and the OpenSpec root');
      expect(body).not.toMatch(/`openspec list --json`[^.]*schema/i);
    }
  });

  // One text for every profile: it names the sync workflow "if installed"
  // and the inline merge otherwise, whether or not sync sits beside it.
  it('keeps bulk archive sync available with and without the sync workflow', () => {
    const variants = [
      [
        getSkillTemplates(['bulk-archive', 'sync']).find((entry) => entry.workflowId === 'bulk-archive')!.template.instructions,
        getSkillTemplates(['bulk-archive'])[0].template.instructions,
        'openspec-sync-specs',
      ],
      [
        getCommandTemplates(['bulk-archive', 'sync']).find((entry) => entry.id === 'bulk-archive')!.template.content,
        getCommandTemplates(['bulk-archive'])[0].template.content,
        '/opsx:sync',
      ],
    ] as const;

    for (const [withSync, withoutSync, workflow] of variants) {
      const syncStep = (text: string) => text.slice(
        text.indexOf('a. **Sync included delta specs**'),
        text.indexOf('b. **Verify included delta specs')
      );

      expect(withoutSync).toBe(withSync);
      expect(syncStep(withSync)).toContain(
        `Run the \`${workflow}\` workflow inline if that skill is installed, or otherwise perform the delta-to-main-spec merge inline yourself`
      );
      expect(syncStep(withSync)).toContain('`includedDeltas`');
      expect(syncStep(withSync)).toContain('`excludedDeltas`');
      expect(withSync).toContain(
        `If sync is requested, run the \`${workflow}\` workflow inline if that skill is installed, or otherwise perform the delta-to-main-spec merge inline yourself`
      );
    }
  });

  it('keeps archive sync available with and without the sync workflow', () => {
    const variants = [
      [
        getSkillTemplates(['archive', 'sync']).find((entry) => entry.workflowId === 'archive')!.template.instructions,
        getSkillTemplates(['archive'])[0].template.instructions,
        'openspec-sync-specs',
      ],
      [
        getCommandTemplates(['archive', 'sync']).find((entry) => entry.id === 'archive')!.template.content,
        getCommandTemplates(['archive'])[0].template.content,
        '/opsx:sync',
      ],
    ] as const;

    for (const [withSync, withoutSync, workflow] of variants) {
      const syncStep = (text: string) => text.slice(
        text.indexOf('4. **Assess delta spec sync state**'),
        text.indexOf('5. **Perform the archive**')
      );

      expect(withoutSync).toBe(withSync);
      expect(syncStep(withSync)).toContain(
        `run the \`${workflow}\` workflow inline if that skill is installed, or otherwise perform the delta-to-main-spec merge inline yourself`
      );
      expect(withSync).toContain(
        `If sync is requested, run the \`${workflow}\` workflow inline if that skill is installed, or otherwise perform the delta-to-main-spec merge inline yourself`
      );
    }
  });
});
