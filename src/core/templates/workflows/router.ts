/**
 * The router skill: the one place to start for anything OpenSpec. It answers
 * questions about where things stand and how OpenSpec works, hands a request
 * to the workflow skill that does it, and runs several of them in order. It
 * holds no workflow steps of its own. What it needs only sometimes lives in
 * its `references/` files.
 */
import type { SkillTemplate } from '../types.js';
import { ROUTER_PROJECT_ROOT_GUARD } from './project-root.js';

export const ROUTER_SKILL_NAME = 'openspec';

const WHERE_THINGS_STAND = `# Where things stand

Use this when the user asks where things stand or what to do next. Look before you answer:

- \`openspec list --json\` lists the changes in progress.
- \`openspec status --change "<name>" --json\` shows which parts of a change's plan exist and what comes next. \`openspec status --all --json\` does this for every change.
- \`openspec show "<name>"\` prints a change or a spec.
- If the user names a store, add \`--store <id>\` to each of these. \`openspec store list --json\` lists the stores.

Say where things stand in a sentence or two, name the next step and the skill that does it, and offer to do it. Do not start it until they say so.
`;

const ANSWERS = `# Answers to common questions

Check an answer against the CLI's own help (\`openspec <command> --help\`) before you rely on a flag.

## Where things live

- \`openspec/specs/<capability>/spec.md\`: how the system behaves today, as requirements with scenarios.
- \`openspec/changes/<name>/\`: one planned change. Usually \`proposal.md\`, \`specs/\` (the spec updates), \`design.md\` (optional), and \`tasks.md\`.
- \`openspec/changes/archive/\`: finished changes.
- \`openspec/config.yaml\`: the project's schema, workflow guidance, and linked presets.

## Checking things

- What is in progress: \`openspec list\`. The specs: \`openspec list --specs\`.
- Where one change stands: \`openspec status --change "<name>"\`.
- Read a change or a spec: \`openspec show "<name>"\`.
- Check the files are well formed: \`openspec validate "<name>"\`, or \`openspec validate --all\`.
- A dashboard of everything: \`openspec view\`.

## Setting things up

- Set up a project, or add an agent to it: \`openspec init\`.
- Choose which skills are installed: \`openspec config profile\`, then \`openspec update\` in each project.
- Refresh the skills after upgrading OpenSpec: \`openspec update\`.
- See or change the artifact workflow: \`openspec schemas\` lists the schemas, \`openspec templates\` shows where each artifact's template comes from.
- Use the same setup in several projects: share it as a preset.

### Write project guidance in \`openspec/config.yaml\`

Keep a line only if it changes how the agent writes artifacts or carries out a workflow. Leave out general project documentation and facts the agent can read from the code, such as the tech stack.

- Put shared constraints in \`context\`. Every artifact gets them, as do create, apply, and archive.
- Put instructions for one artifact under \`rules\`, keyed by its ID in the project's schema.
- For how to apply or archive a change, use \`operations.apply.guidance\` or \`operations.archive.guidance\`.

\`\`\`yaml
schema: spec-driven
context: |
  Write all artifacts in Spanish.
rules:
  proposal:
    - State what is out of scope.
\`\`\`

Before editing, check for \`<root.path>/openspec/config.yaml\`, then \`config.yml\`. Read and update the existing file if present. Preserve unrelated settings and edit only after the user approves the wording.

### Set up checks and actions

Configure \`lifecycle\` in the project's \`openspec/config.yaml\`, or in the selected store's config. Define each action under \`actions\` with \`instructions\` and an optional \`title\` and \`description\`. Under \`triggers\`, add \`on\`, \`action\` (the action ID), and \`mode\`.

Choose \`on\` based on when the user wants the action to run. Use \`change.create.before\` or \`change.create.completed\` for creation, \`change.apply.before\` or \`change.apply.completed\` for implementation, and \`change.archive.before\` or \`change.archive.completed\` for archiving. Create completes before the first planning artifact. Use \`auto\` to run the action automatically or \`suggest\` to ask first.

Preserve existing actions and triggers. Confirm the proposed configuration with the user before editing. Validate it with \`openspec lifecycle actions\`, adding \`--store <id>\` for a selected store.

## Stores

A store is a separate OpenSpec repository registered on this machine, for specs that live outside the code. \`openspec store --help\` lists its commands. Most commands accept \`--store <id>\` to work in a store instead of this project.

## Something is wrong

- Run \`openspec doctor\` and read what it reports.
- To tell the maintainers, use \`openspec feedback "<message>"\`, after the user approves the message.
`;

export function getRouterSkillTemplate(): SkillTemplate {
  return {
    name: ROUTER_SKILL_NAME,
    description: 'The starting point for anything OpenSpec. Use when the user asks for OpenSpec work without naming a skill, wants to write or edit openspec/config.yaml, is unsure how to do something in OpenSpec, asks where a change stands or what to do next, or asks for several OpenSpec steps at once. Also use when the user says "openspec" and no more specific OpenSpec skill fits.',
    instructions: `OpenSpec helps people and coding agents agree on what software should do, and keeps that agreement true as the code changes. Each change is planned as an update to the specs, reviewed before code is written, and merged into them once it is built.

Work out what the user needs, then answer their question, configure OpenSpec, or run one or more workflow skills.

**How OpenSpec fits together**

- \`openspec/specs/\` says how the system behaves today.
- \`openspec/changes/<name>/\` holds one planned change: its proposal, spec updates, design and tasks.
- A change usually goes: explore (optional), propose, apply, verify (optional), archive. Archiving updates the specs and moves the change to \`openspec/changes/archive/\`.

${ROUTER_PROJECT_ROOT_GUARD}

**Project configuration:** To write or edit \`openspec/config.yaml\` (or \`config.yml\`), read \`references/answers.md\` and follow its setup guidance.

**When the user is unsure**

If they ask where things stand or what to do next, read \`references/where-things-stand.md\` and follow it.

If they ask how OpenSpec works or how to set something up, read \`references/answers.md\` and answer from it.

**Pick the skill**

When the user asks for work, find the row that matches, then use that skill and follow its steps.

| The user wants to | Use |
|---|---|
| think an idea or problem through before deciding what to build | \`/opsx:explore\` |
| describe what to build and get the whole plan: proposal, specs, design, tasks | \`/opsx:propose\` |
| start a change and write its plan one artifact at a time | \`/opsx:new\` |
| write the next artifact of a change | \`/opsx:continue\` |
| write every remaining artifact of a change at once | \`/opsx:ff\` |
| revise the plan of an existing change | \`/opsx:update\` |
| implement the tasks of a change | \`/opsx:apply\` |
| check the code against a change before archiving it | \`/opsx:verify\` |
| update the main specs from a change and keep the change open | \`/opsx:sync\` |
| finish a change and archive it | \`/opsx:archive\` |
| archive several finished changes at once | \`/opsx:bulk-archive\` |
| take a guided first run through OpenSpec | \`/opsx:onboard\` |

- If the request could mean more than one row, ask which, naming the choices.
- If the required skill is unavailable, stop at that step and tell the user which skill to add using \`openspec config profile\`, then \`openspec update\`. Do not substitute another workflow unless the user explicitly requests an alternative.

**Several steps at once**

For requests with several steps, such as "implement this change, then archive it", run them in order, one skill at a time. Follow each skill's instructions and finish it before starting the next. Stop if a skill needs user input or is unavailable, and explain what remains. If you know a later skill is unavailable, mention it before starting.`,
    references: {
      'answers.md': ANSWERS,
      'where-things-stand.md': WHERE_THINGS_STAND,
    },
    license: 'MIT',
    compatibility: 'Requires openspec CLI.',
    metadata: { author: 'openspec', version: '1.0' },
  };
}
