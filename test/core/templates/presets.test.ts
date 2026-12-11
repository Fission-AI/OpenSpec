import { describe, expect, it } from 'vitest';

import {
  getArchiveChangeSkillTemplate,
  getOpsxArchiveCommandTemplate,
} from '../../../src/core/templates/workflows/archive-change.js';
import {
  getBulkArchiveChangeSkillTemplate,
  getOpsxBulkArchiveCommandTemplate,
} from '../../../src/core/templates/workflows/bulk-archive-change.js';
import { CREATE_PRESET_CHOICE } from '../../../src/core/templates/workflows/create-checkpoint.js';
import {
  getExploreSkillTemplate,
  getOpsxExploreCommandTemplate,
} from '../../../src/core/templates/workflows/explore.js';
import {
  getFfChangeSkillTemplate,
  getOpsxFfCommandTemplate,
} from '../../../src/core/templates/workflows/ff-change.js';
import {
  getNewChangeSkillTemplate,
  getOpsxNewCommandTemplate,
} from '../../../src/core/templates/workflows/new-change.js';
import {
  getOnboardSkillTemplate,
  getOpsxOnboardCommandTemplate,
} from '../../../src/core/templates/workflows/onboard.js';
import {
  getOpsxProposeCommandTemplate,
  getOpsxProposeSkillTemplate,
} from '../../../src/core/templates/workflows/propose.js';

const creators: Array<[string, string]> = [
  ['new skill', getNewChangeSkillTemplate().instructions],
  ['new command', getOpsxNewCommandTemplate().content],
  ['propose skill', getOpsxProposeSkillTemplate().instructions],
  ['propose command', getOpsxProposeCommandTemplate().content],
  ['fast-forward skill', getFfChangeSkillTemplate().instructions],
  ['fast-forward command', getOpsxFfCommandTemplate().content],
  ['explore skill', getExploreSkillTemplate().instructions],
  ['explore command', getOpsxExploreCommandTemplate().content],
  ['onboard skill', getOnboardSkillTemplate().instructions],
  ['onboard command', getOpsxOnboardCommandTemplate().content],
];
const archivers: Array<[string, string]> = [
  ['archive skill', getArchiveChangeSkillTemplate().instructions],
  ['archive command', getOpsxArchiveCommandTemplate().content],
];
const bulkArchivers: Array<[string, string]> = [
  ['bulk archive skill', getBulkArchiveChangeSkillTemplate().instructions],
  ['bulk archive command', getOpsxBulkArchiveCommandTemplate().content],
];

describe('choosing a preset', () => {
  it.each(creators)('comes before the create read and the new change (%s)', (_, body) => {
    const choice = body.indexOf(CREATE_PRESET_CHOICE);
    expect(choice).toBeGreaterThan(-1);
    const rest = body.slice(choice + CREATE_PRESET_CHOICE.length);
    const read = rest.indexOf('openspec instructions create --json');
    const create = rest.indexOf('openspec new change "<name>"');
    expect(read).toBeGreaterThan(-1);
    expect(create).toBeGreaterThan(read);
  });

  it.each([
    ['uses the default', "Otherwise pass neither, so the change gets the project's default"],
    [
      'uses a preset or schema only if the user names one',
      'Pass `--preset "<preset-name>"` or `--schema "<schema-name>"` only if the user names one',
    ],
    [
      'passes it to both commands',
      'pass it to both `openspec instructions create` and `openspec new change`',
    ],
    ['stops on an old CLI', "or doesn't recognize `--preset`, report the error"],
    ['stops on an error', 'whose `code` starts with `preset_`'],
  ])('%s', (_, expected) => {
    expect(CREATE_PRESET_CHOICE).toContain(expected);
  });
});

describe('archiving a change whose preset can\'t be loaded', () => {
  it.each(archivers)('stops, but continues if the lookup fails another way (%s)', (_, body) => {
    const lookup = body.indexOf('openspec instructions archive --change "<name>" --json');
    const stop = body.indexOf('If it reports a preset error, with a `code` that starts with `preset_`');
    const keepGoing = body.indexOf('Apart from preset errors, this lookup is advisory and');
    expect(lookup).toBeGreaterThan(-1);
    expect(stop).toBeGreaterThan(lookup);
    expect(keepGoing).toBeGreaterThan(stop);
    expect(body.slice(stop, keepGoing)).toContain('stop before syncing specs or moving the change');
    expect(body.slice(keepGoing)).toMatch(/older CLI that\s+does not support this command yet — continue/);
  });

  it.each(bulkArchivers)('leaves it out of the batch, and archives the others (%s)', (_, body) => {
    const lookup = body.indexOf('openspec instructions archive --change "<selected-change>" --json');
    const leaveOut = body.indexOf('Treat a change as not selected, and continue with the others');
    const presetError = body.indexOf('**A preset error**, with a `code` that starts with `preset_`');
    const keepGoing = body.indexOf('Apart from preset errors, this lookup is advisory and optional');
    expect(lookup).toBeGreaterThan(-1);
    expect(leaveOut).toBeGreaterThan(lookup);
    expect(presetError).toBeGreaterThan(leaveOut);
    expect(keepGoing).toBeGreaterThan(presetError);
    expect(body.slice(keepGoing)).toMatch(/older CLI that does not support this command yet — continue/);
  });

  it.each(bulkArchivers)('stops if changes cannot be listed, such as when a preset collection is missing (%s)', (_, body) => {
    expect(body).toContain(
      'Run `openspec list --json` to get all active changes. If it reports an error, report its `message` and `fix` and stop.'
    );
  });

  it.each(bulkArchivers)('never mixes the inputs of different changes (%s)', (_, body) => {
    expect(body).toContain('Once for each selected change, run');
    expect(body).toContain('Use each response only for its own change.');
    expect(body).toContain("- Apply each change's runtime context to that change");
    expect(body).not.toContain('every change in the batch');
    expect(body).not.toMatch(/archive inputs once (?:for the|per) selected root/);
  });
});
