/**
 * The router skill: the one place to start for anything OpenSpec. It answers
 * questions about where things stand and how OpenSpec works, hands a request
 * to the workflow skill that does it, and runs several of them in order. It
 * holds no workflow steps of its own. What it needs only sometimes lives in
 * its `references/` files.
 */
import type { SkillTemplate } from '../types.js';

export const ROUTER_SKILL_NAME = 'openspec';

const WHERE_THINGS_STAND = `# Where things stand

Use this when the user asks where things stand or what to do next. Look before you answer:

- \`openspec context --all --json\` discovers all available planning locations (local repo and registered stores), their specs, and active changes across checkouts and Git worktrees, with each change's \`rootPath\`.
- \`openspec list --json\` lists the changes in progress for a single root.
- \`openspec status --change "<name>" --json\` shows which parts of a change's plan exist and what comes next. \`openspec status --all --json\` does this for every change.
- \`openspec show "<name>"\` prints a change or a spec.
- When targeting another root or registered store, add \`--root <path>\` or \`--store <id>\` to \`list\`, \`status\`, and \`show\`.

Say where things stand in a sentence or two, name the next step and the skill that does it, and offer to do it. Do not start it until they say so.
`;

const ANSWERS = `# Answers to common questions

Use this when the user asks how OpenSpec works or how to set it up. Check an answer against the CLI's own help (\`openspec <command> --help\`) before you rely on a flag.

## Where things live

- \`openspec/specs/<capability>/spec.md\`: how the system behaves today, as requirements with scenarios.
- \`openspec/changes/<name>/\`: one planned change. Usually \`proposal.md\`, \`specs/\` (the spec updates), \`design.md\` (optional), and \`tasks.md\`.
- \`openspec/changes/archive/\`: finished changes.
- \`openspec/config.yaml\`: the project's schema, \`context\` lines every agent reads, and per-artifact \`rules\`.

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
- Teach agents something about this project: add a short line under \`context\` in \`openspec/config.yaml\`. Edit the file only after the user approves the wording.
- See or change the artifact workflow: \`openspec schemas\` lists the schemas, \`openspec templates\` shows where each artifact's template comes from.

### Set up checks and actions

Configure \`lifecycle\` in the project's \`openspec/config.yaml\`, or in the selected store's config. Define each action under \`actions\` with \`instructions\` and an optional \`title\` and \`description\`. Under \`triggers\`, add \`on\`, \`action\` (the action ID), and \`mode\`.

Choose \`on\` based on when the user wants the action to run. Use \`change.create.before\` or \`change.create.completed\` for creation, \`change.apply.before\` or \`change.apply.completed\` for implementation, and \`change.archive.before\` or \`change.archive.completed\` for archiving. Create completes before the first planning artifact. Use \`auto\` to run the action automatically or \`suggest\` to ask first.

Preserve existing actions and triggers. Confirm the proposed configuration with the user before editing. Validate it with \`openspec lifecycle actions\`, adding \`--root <path>\` or \`--store <id>\` when targeting another root.

## Stores & external roots

Any directory containing \`openspec/\` (another repo, a Git worktree, or a plain folder) can be targeted directly with \`--root <path>\` without registering it. A store is a standalone OpenSpec repository registered on this machine for friendly naming (\`--store <id>\`) and cross-location discovery (\`openspec context --all\`). Connect an existing planning repo once with \`openspec store register <path>\` (add \`--yes\` if it does not yet have \`.openspec-store/store.yaml\`), or create a new one with \`openspec store setup\`. To isolate independent changes in a shared external Git repo, create a standard Git worktree at an absolute path outside the repo (\`git -C <repo> worktree add <repo>-<change> -b <branch>\`), pass \`--root <repo>-<change>\`, and remove the worktree with \`git worktree remove\` after merging. \`openspec store --help\` lists all store commands.

## Something is wrong

- Run \`openspec doctor\` and read what it reports.
- To tell the maintainers, use \`openspec feedback "<message>"\`, after the user approves the message.
`;

export function getRouterSkillTemplate(): SkillTemplate {
  return {
    name: ROUTER_SKILL_NAME,
    description: 'The starting point for anything OpenSpec. Use when the user asks for OpenSpec work without naming a skill, is unsure how to do something in OpenSpec, asks where a change stands or what to do next, or asks for several OpenSpec steps at once. Also use when the user says "openspec" and no more specific OpenSpec skill fits.',
    instructions: `OpenSpec helps people and coding agents agree on what software should do, and keeps that agreement true as the code changes. Each change is planned as an update to the specs, reviewed before code is written, and merged into them once it is built.

You are the starting point for anything OpenSpec in this project. Work out what the user needs, then do one of three things: answer their question, hand the request to the skill that does it, or run several skills in order.

**How OpenSpec fits together**

- \`openspec/specs/\` says how the system behaves today.
- \`openspec/changes/<name>/\` holds one planned change: its proposal, spec updates, design and tasks.
- A change usually goes: explore (optional), propose, apply, verify (optional), archive. Archiving updates the specs and moves the change to \`openspec/changes/archive/\`.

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

For requests with several steps, such as "implement this change, then archive it", run them in order, one skill at a time. Follow each skill's instructions and finish it before starting the next. Stop if a skill needs user input or is unavailable, and explain what remains. If you know a later skill is unavailable, mention it before starting.

**If this project does not use OpenSpec**

Run \`openspec context --all --json\` to check for any connected planning locations or active changes. If you picked this skill yourself and \`openspec list --json\` reports \`"root": null\` with no matching connected location or active change, set OpenSpec aside and answer the request normally. If the user asked for OpenSpec and no planning location is connected yet, offer to set up this repo with \`openspec init\` or connect an existing planning repo with \`openspec store register <path>\`.`,
    references: {
      'answers.md': ANSWERS,
      'where-things-stand.md': WHERE_THINGS_STAND,
    },
    license: 'MIT',
    compatibility: 'Requires openspec CLI.',
    metadata: { author: 'openspec', version: '1.0' },
  };
}
