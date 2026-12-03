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
    expectInOrder(main, 'When the user asks to create a change or accepts your offer', 'read `references/create-change.md`');
    expectInOrder(main, 'asks to record a decision in an existing change, or you want to offer to record one',
      'read `references/capture-decisions.md`');
  });

  it('follows the conversation with no fixed process or required output (#1017)', () => {
    expect(main).toContain('Follow the conversation');
    expect(main).toContain('There is no fixed process or required output');
    expect(main).toContain('Go deep where it matters');
    expect(main).toContain('Make complex things easy to understand');
    expect(main).toContain('Ask a question only when the answer would change what gets built');
    expect(main).toContain('Keep these rules out of the conversation');
  });

  it('looks things up before asking, and asks what only the user knows (#1017)', () => {
    expect(main).toContain('Look things up before asking');
    expect(main).toContain('Ask about intent, priorities, and constraints you cannot find in the project');
    expect(main).toContain('Resolve blocking decisions first, one question at a time');
    expect(main).toContain(
      'Explain why the question matters and recommend an option when you have enough evidence'
    );
  });

  it('reads the root first and the project context through it (#696)', () => {
    expectInOrder(
      main,
      'Run `openspec list --json` to find active changes, task status, and the OpenSpec root',
      '`<root.path>/openspec/config.yaml` (or `config.yml`), if present',
      'follow the `rules` for the artifact you are writing',
      'Do not copy either into your replies or files'
    );
  });

  it('keeps a selected store on every command', () => {
    expect(main).toContain('use `openspec store list --json` to find its ID before reading changes or specs');
    expect(main).toContain(
      'Once a registered store is selected, keep `--store <id>` on every command that accepts it, including follow-up commands and commands in references'
    );
    for (const [file, text] of [['create-change.md', createChange], ['capture-decisions.md', captureDecisions]]) {
      expect(text, file).toContain('If a store is selected, keep `--store <id>` on every command below.');
    }
  });

  it('draws diagrams in ASCII and says why (#983)', () => {
    expect(main).toContain('Use ASCII when drawing diagrams so they render consistently in terminals');
  });
});

describe('what explore may change', () => {
  it('reads freely and never implements, even through a lifecycle action (#1715, #1828)', () => {
    expect(main).toContain('run read-only commands or tools without asking');
    expect(main).toContain(
      'Never implement code or change workflow configuration (schemas, templates, or `openspec/config.yaml`), even through lifecycle actions'
    );
    expect(createChange).toContain('Never implement code or change workflow configuration through those actions');
  });

  it('writes planning files only on a request or an accepted offer (#1715)', () => {
    expect(main).toContain('Write planning files only when the user asks or accepts your offer');
    expect(main).toContain('Offer the least that would be useful, usually a proposal');
    expect(main).toContain(
      'name the files and what you would change, ask a direct yes/no question, and wait for a separate reply'
    );
    expect(main).toContain('Agreeing with a design decision is not permission to write');
    expect(main).toContain('Ask before expanding the approved scope');
  });

  // #1828: one rule said `openspec new change` needs a separate yes/no and
  // another said to run it straight away. The request is the confirmation,
  // for the scope it names. An offer the agent made confirms only that offer.
  it('treats an explicit capture request as the confirmation, scoped to what it names (#1828)', () => {
    expectInOrder(
      createChange,
      'Use this when the user asks to capture the discussion as a new change, or says yes to your offer to do that',
      'Create only the change and planning files the user requested or approved',
      'Ask before expanding the scope',
      'Follow the configured Create actions within normal tool permissions',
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
    expect(main).toContain('say in a line that Explore does not implement');
    expect(main).toContain('They can leave Explore and ask for the edit, or you can capture it as a change first');
    expect(main).toContain('Do not push a change on a small edit');
    expect(main).toContain("Implementation starts from the change's tasks after leaving Explore");
    expect(createChange).toMatch(/Do not implement anything\.\n$/);
    expect(captureDecisions).toMatch(/Do not implement anything\.\n$/);
  });
});

describe('references/project-recovery.md', () => {
  it('reads the non-zero exit as the answer (#1645)', () => {
    expect(recovery).toContain('reports `"root": null`');
    expect(recovery).toContain('Read the JSON even if the command exits non-zero');
    expect(recovery).toContain('Do not retry or work around a missing root');
  });

  it('does not mistake an unresolved declared store for an uninitialized project', () => {
    expectInOrder(
      recovery,
      'starts with `Declared in` or `Invalid store declaration in`',
      'Show the user the `message` and `fix`',
      'Stop before writing',
      'Do not treat the project as uninitialized',
      'If you selected Explore automatically'
    );
  });

  it('gets out of the way when it selected itself, and asks when the user named OpenSpec (#1645)', () => {
    const [autoSelected, explicit] = recovery
      .split('\n')
      .filter((line) => line.startsWith('- '));

    expect(autoSelected).toContain('the user did not ask for OpenSpec or this skill');
    expect(autoSelected).toContain('Do not mention OpenSpec setup');
    expect(autoSelected).not.toContain('openspec init');

    expect(explicit).toContain('If the user asked for OpenSpec or this skill');
    expect(explicit).toContain('in one line at the end of your reply, not at the start');
    expect(explicit).toContain('Before writing anything, ask whether to');
    expect(explicit).toContain('`openspec init`');
    expect(explicit).toContain('`--store <id>`');
    expect(explicit).toContain('continue without OpenSpec');
    expect(explicit).toContain('Wait for their answer');
  });

  it('never creates the root as a side effect (#1645)', () => {
    expect(recovery).toContain('Never create an OpenSpec root as a side effect');
    expect(recovery).toContain('Run `openspec init` only when the user asks');
    expect(recovery).toContain('Do not create `openspec/` files by hand or run `openspec new change` without a root');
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
      '4. Run `openspec status --change "<name>" --json`. Write the requested artifacts in dependency order',
      'openspec instructions "<artifact-id>" --change "<name>" --json'
    );
  });

  it('still works with a CLI that predates the create read', () => {
    expect(createChange).toContain(
      'If an older CLI returns JSON without a `root` field, use `openspec list --json` for the check and continue without lifecycle actions'
    );
  });

  it('writes from the schema instructions without copying context or rules (#668)', () => {
    expect(createChange).toContain('Follow the `template` and `instruction`');
    expect(createChange).toContain('Read completed files listed in `dependencies`');
    expect(createChange).toContain('Follow `context` and `rules` without copying them into the file');
    expect(createChange).toContain('Verify the file exists and check status again');
  });

  it('skips a conditional prerequisite instead of deadlocking, and asks about any other (#668)', () => {
    expectInOrder(
      createChange,
      'If an artifact is `blocked`, check every missing dependency',
      'read `openspec instructions "<prerequisite-id>" --change "<name>" --json`',
      'Skip it only if its own `instruction` makes it conditional and that condition does not apply',
      'Tell the user and remember the skip',
      'If a required dependency is still missing, do not write the blocked artifact',
      'Ask before creating any required file the user did not request',
      'Continue despite `blocked` only if all remaining missing dependencies were deliberately skipped',
      'If its own instruction makes it conditional and the condition does not apply, skip it, tell the user'
    );
  });

  it('says where the work continues and stops', () => {
    expect(createChange).toContain('Stop when the requested artifacts are written or skipped');
    expect(createChange).toContain("implementation starts from the change's tasks after they leave Explore");
  });
});

describe('references/capture-decisions.md', () => {
  it('resolves the change and its schema before choosing a file (#2084)', () => {
    expectInOrder(
      captureDecisions,
      '1. Run `openspec status --change "<name>" --json`',
      'These are examples for the default spec-driven schema',
      'For other schemas, use the artifacts that schema defines'
    );
  });

  it('waits for a reply when recording is its own idea (#1715)', () => {
    expect(captureDecisions).toContain(
      'Otherwise, name the file and the proposed edit, ask a direct yes/no question, and wait for a separate reply'
    );
    expect(captureDecisions).toContain('If they decline, move on');
  });

  it('changes only what was decided, and uses the schema instructions for a new file', () => {
    expect(captureDecisions).toContain('update every file it contradicts, so the change agrees with itself');
    expect(captureDecisions).toContain('Leave unrelated content alone');
    expect(captureDecisions).toContain(
      'If you need to create a file, run `openspec instructions "<artifact-id>" --change "<name>" --json`'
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
