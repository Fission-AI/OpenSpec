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

- \`openspec list --json\` lists the changes in progress in the active root.
- \`openspec roots --changes --json\` discovers OpenSpec roots across the current repo, declared/referenced stores, and Git worktrees (read-only).
- \`openspec status --change "<name>" --json\` shows which parts of a change's plan exist and what comes next. \`openspec status --all --json\` does this for every change.
- \`openspec show "<name>"\` prints a change or a spec.
- When targeting another root or worktree, add \`--root <path>\` (or \`--store <id>\` for a registered alias) to each command.

Say where things stand in a sentence or two, name the next step and the skill that does it, and offer to do it. Do not start it until they say so.
`;

const EXTERNAL_ROOTS = `# External roots, stores, and Git worktrees

Use this when planning lives outside the current checkout, spans multiple repos, or uses Git worktrees.

## Discovering roots

Run \`openspec roots --json\` (or \`openspec roots --changes --specs --json\`) for a read-only view of every root OpenSpec can see:

- \`relationship: "current"\` or \`"declared"\`: the active root for this directory.
- \`relationship: "referenced"\`: upstream roots declared in \`openspec/config.yaml\` \`references:\` (read-only context for this work).
- \`relationship: "available"\`: other registered roots on this machine. Do not assume an \`available\` root is relevant to the current task unless the user names it or asks for it.

## Targeting any root or worktree

- Pass \`--root <path>\` on any root-aware command (\`list\`, \`show\`, \`status\`, \`instructions\`, \`new change\`, \`validate\`, \`archive\`, \`templates\`, \`schemas\`, \`doctor\`, \`lifecycle actions\`, \`view\`) to target an exact directory or Git worktree directly — no registration required. Secondary Git worktrees must use \`--root <worktree-path>\` even when the parent repository has a \`store_id\` (since \`--store <id>\` always targets the registered primary checkout).
- Pass \`--store <id>\` to target a locally registered primary checkout alias (created with \`openspec store register <path>\`, which never modifies the target repository).
- \`--root <path>\` fails closed on config-only \`store:\` pointer repos so writes never silently redirect elsewhere.
- Keep the chosen \`--root <path>\` or \`--store <id>\` flag sticky on every follow-up command.

## Git worktrees and permissions

- OpenSpec is strictly read-only with respect to Git: it inspects worktrees and branches, and never runs \`git worktree add\`, \`checkout\`, \`commit\`, or \`push\`.
- Git and the user's coding tool own worktree creation and filesystem write boundaries. Many agent sandboxes allow reading external repos while blocking writes outside the workspace or blocking writes to \`.git\` (which prevents \`git worktree add\` even when a directory is added).
- If writing to an external root or creating a Git worktree is blocked by filesystem, tool, or sandbox permissions, stop and ask the user to grant write access or create the worktree themselves — do not work around permissions or write planning files into the wrong repo.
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
- Discover roots, stores, and worktrees: \`openspec roots\`, \`openspec roots --changes\`.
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

Configure \`lifecycle\` in the project's \`openspec/config.yaml\`, or in the selected root's config. Define each action under \`actions\` with \`instructions\` and an optional \`title\` and \`description\`. Under \`triggers\`, add \`on\`, \`action\` (the action ID), and \`mode\`.

Choose \`on\` based on when the user wants the action to run. Use \`change.create.before\` or \`change.create.completed\` for creation, \`change.apply.before\` or \`change.apply.completed\` for implementation, and \`change.archive.before\` or \`change.archive.completed\` for archiving. Create completes before the first planning artifact. Use \`auto\` to run the action automatically or \`suggest\` to ask first.

Preserve existing actions and triggers. Confirm the proposed configuration with the user before editing. Validate it with \`openspec lifecycle actions\`, adding \`--root <path>\` or \`--store <id>\` for an external root.

## External roots and stores

Any directory with \`openspec/\` can be targeted directly with \`--root <path>\` (including standalone planning repos and Git worktrees). To give a checkout a short local alias on this machine without modifying the repo, run \`openspec store register <path>\` and target it with \`--store <id>\`. Run \`openspec roots\` to inspect all visible roots and \`openspec store --help\` for registration commands.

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

${ROUTER_PROJECT_ROOT_GUARD}

**When the user is unsure**

If they ask where things stand or what to do next, read \`references/where-things-stand.md\` and follow it.

If they ask how OpenSpec works or how to set something up, read \`references/answers.md\` and answer from it.

If the work spans another planning repo, registered store, or Git worktree, read \`references/external-roots.md\`.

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
      'external-roots.md': EXTERNAL_ROOTS,
      'where-things-stand.md': WHERE_THINGS_STAND,
    },
  };
}
