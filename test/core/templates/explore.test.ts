import { describe, expect, it } from 'vitest';

import { getSkillTemplates } from '../../../src/core/shared/skill-generation.js';

const skill = getSkillTemplates().find(e => e.workflowId === 'explore')!.template;

const NON_ASCII = /[^\x00-\x7F]/;

function fencedBlockLines(body: string): Array<[number, string]> {
  const lines: Array<[number, string]> = [];
  let inFence = false;

  body.split('\n').forEach((line, index) => {
    if (line.trimStart().startsWith('```')) {
      inFence = !inFence;
      return;
    }
    if (inFence) {
      lines.push([index + 1, line]);
    }
  });

  return lines;
}

describe('explore templates', () => {
  // Regression for #983: the worked examples drew boxes and tables with
  // Unicode box-drawing, arrow, and marker glyphs. Agents copy those
  // examples verbatim, and on terminals that render the glyphs
  // double-width the right border of every padded box drifted loose.
  it('draws every fenced example with plain ASCII only (#983)', () => {
    const offenders = fencedBlockLines(skill.instructions)
      .filter(([, line]) => NON_ASCII.test(line))
      .map(([lineNumber, line]) => `${lineNumber}: ${line}`);

    expect(offenders, 'fenced examples must be pure ASCII').toEqual([]);
  });

  // The golden hashes only show that this text changed, not that a safeguard
  // was lost. Shortening the skill in #2454 dropped these.
  it('keeps the safeguards for creating a change', () => {
    const createChange = skill.references!['create-change.md'];

    expect(createChange).toContain('Run `openspec new change "<name>"`. If it fails, report the error and stop.');
    expect(createChange).toContain('Before any retry, check what the action already did.');
    expect(createChange).toContain('Apply its `context` and `rules` without copying them into the artifact.');
  });

  // `openspec status` does not return a linked preset's context and rules.
  it('applies context and rules when it edits an existing change', () => {
    expect(skill.instructions).toContain(
      'Before editing an artifact, run `openspec instructions "<artifact-id>" --change "<name>" --json` and apply its `context` and `rules` without copying them into the artifact.'
    );
  });

  it('limits the specs/ path to the default schema', () => {
    expect(skill.instructions).toContain(
      'With the default schema, a spec goes at `specs/<capability-path>/spec.md`. With another schema, use the path `artifactPaths` gives.'
    );
  });
});
