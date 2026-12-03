import { describe, expect, it } from 'vitest';

import {
  generateSkillFiles,
  getCommandTemplates,
  getSkillTemplates,
} from '../../../src/core/shared/skill-generation.js';
import { skillText } from '../../helpers/skill-text.js';

// Explore is a short SKILL.md plus three reference files the agent reads only
// when the conversation calls for them. These tests pin what each file must
// keep saying. The issue numbers name the regression each rule came from.
const skill = getSkillTemplates().find((entry) => entry.workflowId === 'explore')!.template;
const main = skill.instructions;
const references = skill.references!;
const recovery = references['project-recovery.md'];
const createChange = references['create-change.md'];
const captureDecisions = references['capture-decisions.md'];
const everything = skillText(skill);

function expectInOrder(text: string, ...parts: string[]): void {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    expect(at, `"${part}" is missing or out of order`).toBeGreaterThanOrEqual(0);
    from = at + part.length;
  }
}

describe('explore SKILL.md', () => {
  it('holds only what every conversation needs', () => {
    // Creating a change and writing artifacts are conditional, so their steps
    // stay out of the text every conversation loads.
    for (const conditional of ['openspec new change', 'openspec instructions', 'lifecycle.', 'resolvedOutputPath']) {
      expect(main, conditional).not.toContain(conditional);
    }
    // No scripted dialogue or diagram examples for the agent to copy.
    expect(main).not.toContain('```');
  });

  it('says when to read each reference', () => {
    expect(Object.keys(references).sort()).toEqual([
      'capture-decisions.md',
      'create-change.md',
      'project-recovery.md',
    ]);
    expectInOrder(main, 'If `root` is `null`, read `references/project-recovery.md`');
    expectInOrder(main, 'asks to capture this as a new change, or accepts your offer', 'read `references/create-change.md`');
    expectInOrder(main, 'belongs in a change that already exists', 'read `references/capture-decisions.md`');
  });

  it('is a conversation with no required steps or ending (#1017)', () => {
    expect(main).toContain('Explore is a conversation, not a workflow');
    expect(main).toContain('There are no steps to finish and nothing you have to produce');
    expect(main).toContain('there is no required ending');
    expect(main).toContain('This is thinking time, so go deep where it matters');
    expect(main).toContain('Make complex things easy to understand');
    expect(main).toContain('Ask a question only when the answer would change what gets built');
    expect(main).toContain('Keep the rules on this page out of the conversation');
  });

  it('looks things up before asking, and asks what only the user knows (#1017)', () => {
    expect(main).toContain('Do not ask the user for facts you can find in the code, the specs, or a change');
    expect(main).toContain('Ask them what only they know');
    expect(main).toContain(
      'ask that one question, say what it decides, and give your recommendation if the evidence supports one'
    );
  });

  it('reads the root first and the project context through it (#696)', () => {
    expectInOrder(
      main,
      'Start with `openspec list --json`',
      '`root` says where the project\'s OpenSpec files live',
      '`<root.path>/openspec/config.yaml` (or `config.yml`), if it exists'
    );
    expect(main).toContain('Each rule applies only when you write the artifact it is keyed to');
    expect(main).toContain('do not copy them into the conversation or into an artifact');
  });

  it('keeps a selected store on every command', () => {
    expect(main).toContain('`openspec store list --json` lists the registered store ids');
    expect(main).toContain(
      'Add `--store <id>` to every command above and keep it on every later command that reads or writes specs or changes'
    );
    for (const [file, text] of [['create-change.md', createChange], ['capture-decisions.md', captureDecisions]]) {
      expect(text, file).toContain('If the user named a store, add `--store <id>` to every command below.');
    }
  });

  it('draws diagrams in plain ASCII and says why (#983)', () => {
    expect(main).toContain('Draw diagrams in plain ASCII');
    expect(main).toContain('render at different widths');
  });
});

describe('what explore may change', () => {
  it('reads freely and never implements, even through a lifecycle action (#1715, #1828)', () => {
    expect(main).toContain('run read-only commands or tools without confirmation');
    expect(main).toContain(
      'Do not write application code or change workflow configuration (schemas, templates, or `openspec/config.yaml`) in Explore, even when a lifecycle action says to'
    );
    expect(createChange).toContain('Never implement code in Explore, even when a lifecycle action says to');
  });

  it('writes planning artifacts only on a request or an accepted offer (#1715)', () => {
    expect(main).toContain('Write planning artifacts only when the user asks you to, or says yes to an offer you made');
    expect(main).toContain('offer the least that would be useful, which is usually a proposal');
    expect(main).toContain('Name the files you would write, ask a direct yes/no question, and wait for the reply');
    expect(main).toContain('Answering a design question is never consent to write');
    expect(main).toContain('Write only what was asked for or agreed to, and ask before going further');
  });

  // #1828: one rule said `openspec new change` needs a separate yes/no and
  // another said to run it straight away. The request is the confirmation,
  // for the scope it names. An offer the agent made confirms only that offer.
  it('treats an explicit capture request as the confirmation, scoped to what it names (#1828)', () => {
    expectInOrder(
      createChange,
      "A user's request to capture a new change confirms creation and the artifacts they requested",
      'An accepted offer confirms only what you offered',
      'Once creation is confirmed, follow the configured Create actions within normal tool permissions',
      'Outside those actions, write only the confirmed change artifacts',
      'Ask before expanding the capture scope',
      '1. Run `openspec instructions create --json`'
    );
    expect(createChange).not.toContain('Do not ask for a second confirmation');
  });

  // No `toContain` can see a second, contradictory rule added elsewhere, which
  // is what #1828 was. So collect every sentence that couples consent language
  // to capturing and require each one to be a rule listed here. This is
  // lexical: a rule that reverses these without a consent word is review's job.
  const CONSENT = /\b(confirm(?:ation|s|ed)?|yes\/no|approv(?:al|es|ed)|permission|consent)\b/i;
  const CAPTURE = /(openspec new change|captur|record)/i;
  const SANCTIONED = [
    /^A user's request to capture a new change confirms creation and the artifacts they requested\.$/,
    /^An accepted offer confirms only what you offered\.$/,
    /^Once creation is confirmed, follow the configured Create actions within normal tool permissions\.$/,
    /^Outside those actions, write only the confirmed change artifacts\.$/,
    /^Do not create an unrequested prerequisite unless the user approves\.$/,
    /^If the user asked you to record it, that is your confirmation for what they named\.$/,
  ];

  it('adds no other rule coupling consent to capture (#1828)', () => {
    const unsanctioned = everything
      .split(/(?<=[.:])\s+/)
      .map((sentence) => sentence.replace(/\s+/g, ' ').replace(/^\d+\. /, '').trim())
      .filter((sentence) => CONSENT.test(sentence) && CAPTURE.test(sentence))
      .filter((sentence) => !SANCTIONED.some((allowed) => allowed.test(sentence)));

    expect(unsanctioned).toEqual([]);
  });

  it('offers a change instead of implementing, and stops after capturing (#869)', () => {
    expect(main).toContain('Explore does not implement, so say that in a line and give both ways forward');
    expect(main).toContain('leave Explore and ask for the edit directly, or you can capture the discussion as a change first');
    expect(main).toContain('Do not push a change on a small edit');
    expect(main).toContain('implementation starts from its tasks after they leave Explore');
    expect(createChange).toContain('Capturing artifacts never starts implementing them');
    expect(captureDecisions).toContain('Recording a decision never starts implementing it');
  });
});

describe('references/project-recovery.md', () => {
  it('reads the non-zero exit as the answer (#1645)', () => {
    expect(recovery).toContain('reports `"root": null`');
    expect(recovery).toContain('That is the answer, not a broken CLI');
  });

  it('does not mistake an unresolved declared store for an uninitialized project', () => {
    expectInOrder(
      recovery,
      'starts with `Declared in` or `Invalid store declaration in`',
      'Do not treat it as uninitialized',
      "Show the user that entry's `message` and `fix`",
      'You picked Explore yourself'
    );
  });

  it('gets out of the way when it selected itself, and asks when the user named OpenSpec (#1645)', () => {
    const [autoSelected, explicit] = recovery
      .split('\n')
      .filter((line) => line.startsWith('- '));

    expect(autoSelected).toContain('the user did not name OpenSpec or this skill');
    expect(autoSelected).toContain('Do not ask them to set anything up');
    expect(autoSelected).not.toContain('openspec init');

    expect(explicit).toContain('named OpenSpec, named this skill, or invoked it by name');
    expect(explicit).toContain('Do not open with the missing root');
    expect(explicit).toContain('Before anything would be written, stop and ask how to proceed');
    expect(explicit).toContain('`openspec init`');
    expect(explicit).toContain('`--store <id>`');
    expect(explicit).toContain('continue without OpenSpec');
    expect(explicit).toContain('Wait for their answer');
  });

  it('never creates the root as a side effect (#1645)', () => {
    expect(recovery).toContain('never create the root as a side effect');
    expect(recovery).toContain('Do not run `openspec init` until the user asks for it');
    expect(recovery).toContain('do not create `openspec/` files by hand');
  });
});

describe('references/create-change.md', () => {
  it('checks the project, then scaffolds with the CLI before any artifact (#668, #720, #1503)', () => {
    expectInOrder(
      createChange,
      '1. Run `openspec instructions create --json` and read `root`',
      'If it is `null`, stop and read `references/project-recovery.md`',
      'If `lifecycleError` is present',
      'If `lifecycle.before` is present',
      '2. Run `openspec new change "<name>"`',
      'Never create a new change directory under `openspec/changes/` by hand',
      '`.openspec.yaml`',
      'handle `lifecycle.completed` once',
      '3. If the user asked only to start a change, show `openspec status --change "<name>"` and stop',
      '4. Write each requested artifact',
      'openspec instructions "<artifact-id>" --change "<name>" --json'
    );
  });

  it('still works with a CLI that predates the create read', () => {
    expect(createChange).toContain(
      'If an older CLI returns JSON without a `root` field, use `openspec list --json` for the check and continue without lifecycle actions'
    );
  });

  it('writes from the schema instructions without copying context or rules (#668)', () => {
    expect(createChange).toContain('follow its `template` and `instruction`');
    expect(createChange).toContain('Read the finished files listed in `dependencies`');
    expect(createChange).toContain('Apply `context` and `rules` as constraints without copying them into the artifact');
    expect(createChange).toContain('Verify the file exists at that output path');
  });

  it('skips a conditional prerequisite instead of deadlocking, and asks about any other (#668)', () => {
    expectInOrder(
      createChange,
      'If the `instruction` makes the artifact conditional and the condition does not apply to this change, skip it and tell the user',
      'may be `blocked` by a prerequisite the user did not ask for',
      'Run `openspec instructions "<prerequisite-id>" --change "<name>" --json` for it',
      'If its `instruction` makes it conditional and the condition does not apply to this change, skip it and tell the user',
      "only if skipped conditional prerequisites are the requested artifact's sole missing dependencies",
      'run `openspec instructions` for it despite the blocked status',
      'In every other case, explain the dependency and ask before expanding the capture',
      'Do not create an unrequested prerequisite unless the user approves'
    );
  });

  it('says where the work continues and stops', () => {
    expect(createChange).toContain('Stop when what was asked for is written');
    expect(createChange).toContain("implementation starts from the change's tasks after they leave Explore");
  });
});

describe('references/capture-decisions.md', () => {
  it('resolves the change and its schema before choosing a file (#2084)', () => {
    expectInOrder(
      captureDecisions,
      '1. Run `openspec status --change "<name>" --json`',
      "The files below are the default spec-driven schema's",
      'Never create an artifact the schema does not define'
    );
  });

  it('waits for a reply when recording is its own idea (#1715)', () => {
    expect(captureDecisions).toContain(
      'If it is your idea, name each file and what you would change, ask a direct yes/no question, and wait for the reply'
    );
    expect(captureDecisions).toContain('If they decline, move on');
  });

  it('changes only what was decided, and uses the schema instructions for a new file', () => {
    expect(captureDecisions).toContain('update every artifact it contradicts, so the change agrees with itself');
    expect(captureDecisions).toContain('Make those edits and leave the rest of each file as it is');
    expect(captureDecisions).toContain(
      'If the artifact has no file yet, run `openspec instructions "<artifact-id>" --change "<name>" --json`'
    );
  });
});

describe('explore reference files', () => {
  it('open by saying when to use them', () => {
    for (const [file, text] of Object.entries(references)) {
      expect(text.split('\n')[2], file).toMatch(/^Use this when /);
    }
  });

  // A skill ships its own references. Pointing at a file installed with
  // another skill would break whenever that skill is not in the profile.
  it('point only at files this skill ships', () => {
    const named = [...everything.matchAll(/references\/([a-z-]+\.md)/g)].map((match) => match[1]);
    expect(named.length).toBeGreaterThan(0);
    for (const file of named) expect(Object.keys(references), file).toContain(file);
    expect(everything).not.toContain('/opsx:');
  });

  it('are generated beside SKILL.md, which records their digest', () => {
    const files = generateSkillFiles(skill, 'TEST');
    expect([...files.keys()].sort()).toEqual([
      'SKILL.md',
      'references/capture-decisions.md',
      'references/create-change.md',
      'references/project-recovery.md',
    ]);
    expect(files.get('SKILL.md')).toMatch(/^ {2}references: "[0-9a-f]{12}"$/m);
  });
});

describe('the retired explore command text', () => {
  // Command files are no longer installed. The text is only compared with
  // files on disk during cleanup, so it is the skill in one file, plus the
  // line the command adapters use to place invocation arguments.
  it('is the skill and its references in a single file', () => {
    const command = getCommandTemplates().find((entry) => entry.id === 'explore')!.template;
    expect(command.content.replace(/\n\n\*\*Input\*\*:[^\n]*/, '')).toBe(everything);
    expect(command.content).toMatch(/^\*\*Input\*\*:/m);
  });
});
