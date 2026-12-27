import { describe, expect, it } from 'vitest';
import { getApplyInstructions } from '../../../src/core/templates/workflows/apply-change.js';

/**
 * The Apply skill works from the task files the CLI names in `trackingFiles`
 * and asks the CLI for progress once, when the loop ends. The parsed `tasks`
 * list, with its `sourcePath` and `line`, is deprecated (#2487), so the skill
 * must not send the agent back to it.
 */
describe('apply skill task tracking', () => {
  const skill = getApplyInstructions('skill');

  it('ticks tasks in the task files, not at locations from the parsed list', () => {
    expect(skill).toContain('`trackingFiles`');
    expect(skill).not.toContain('sourcePath');
    expect(skill).not.toMatch(/`line`/);
  });

  it('has the agent read the task files before it reports the remaining tasks', () => {
    // A schema can track files that no artifact generates, and those are in
    // `trackingFiles` but not in `contextFiles`.
    const readStep = skill.indexOf('Read every file listed under `contextFiles` and `trackingFiles`');
    expect(readStep).toBeGreaterThan(-1);
    expect(readStep).toBeLessThan(skill.indexOf('Remaining tasks overview'));
  });

  it('keeps the instruction to tick each task as soon as it is done', () => {
    expect(skill).toContain("as soon as it's done, before starting the next");
  });

  it('rereads the apply instructions once, when the loop ends', () => {
    expect(skill).toContain(
      'When the loop ends, rerun the apply instructions once and take the progress count and `state` you report from that response, not from your own count.'
    );
  });

  it('asks for no reread after each task', () => {
    expect(skill).not.toContain('Rerun the apply instructions and confirm that task is now done');
    expect(skill.match(/rerun the apply instructions/gi)).toHaveLength(1);
  });

  it('leaves the retired command text on the parsed list, so old command files are still recognised', () => {
    const command = getApplyInstructions('command');
    expect(command).toContain('Mark the task complete at its returned `sourcePath` and `line`');
    expect(command).toContain('Rerun the apply instructions and confirm that task is now done and progress changed');
    expect(command).not.toContain('`trackingFiles`');
  });
});
