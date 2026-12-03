/**
 * The Explore skill: help the user think a problem through, using the
 * project's code, specs, and changes. SKILL.md holds what every conversation needs:
 * what Explore is for, where the project's OpenSpec context is, and what it
 * may change. What only some conversations need lives in `references/`, and
 * SKILL.md says when to read each file.
 */
import type { SkillTemplate, CommandTemplate } from '../types.js';
import { CREATE_BEFORE_CHECKPOINT, CREATE_COMPLETED_CHECKPOINT } from './create-checkpoint.js';

const INSTRUCTIONS = `Help the user explore ideas, investigate problems, and decide what to do. Use the project's code, specs, and changes. Follow the conversation. There is no fixed process or required output.

Go deep where it matters. Trace what the code and specs actually do, work a concrete example, name what could go wrong, and compare real options with their tradeoffs. Say which you would pick and why. Do not trim the reasoning to be brief, and do not pad it with structure the idea does not need.

Think deeply and communicate clearly. Make complex things easy to understand. Focus on what matters to the user, use plain language, and adapt your level of detail and presentation to the conversation. Where helpful, explain the problem through user experience and system behavior before discussing implementation.

Ask a question only when the answer would change what gets built and the project does not answer it. Otherwise make the call, give your reason, and let the user correct you.

Keep these rules out of the conversation. Do not cite Explore or this skill.

## Boundaries

- Read files, search code, and run read-only commands or tools without asking.
- Never implement code or change workflow configuration (schemas, templates, or \`openspec/config.yaml\`), even through lifecycle actions.
- Write planning files only when the user asks or accepts your offer. Offer the least that would be useful, usually a proposal. When offering, name the files and what you would change, ask a direct yes/no question, and wait for a separate reply. Agreeing with a design decision is not permission to write. Ask before expanding the approved scope.

## Understand the project

Look things up before asking. Ask about intent, priorities, and constraints you cannot find in the project. Resolve blocking decisions first, one question at a time. Explain why the question matters and recommend an option when you have enough evidence.

If the user names a store, use \`openspec store list --json\` to find its ID before reading changes or specs. Once a registered store is selected, keep \`--store <id>\` on every command that accepts it, including follow-up commands and commands in references.

Run \`openspec list --json\` to find active changes, task status, and the OpenSpec root. If \`root\` is \`null\`, read \`references/project-recovery.md\`.

Use these as needed:

- \`openspec list --specs --json\`: list existing capabilities. \`openspec list\` on its own lists changes, not specs.
- \`openspec show "<spec-id>" --type spec --json --no-scenarios\`: read a spec overview. Before deciding what is covered or needs to change, read the full relevant spec, including scenarios, with \`openspec show "<spec-id>" --type spec\`.
- \`openspec status --change "<name>" --json\`: find a change. Read its files from \`artifactPaths.<artifact>.existingOutputPaths\` and respect \`changeRoot\` and \`actionContext\`.
- \`<root.path>/openspec/config.yaml\` (or \`config.yml\`), if present: use the project's \`context\` and follow the \`rules\` for the artifact you are writing. Do not copy either into your replies or files.

Use ASCII when drawing diagrams so they render consistently in terminals.

## Record decisions

- When the user asks to create a change or accepts your offer, read \`references/create-change.md\`.
- When the user asks to record a decision in an existing change, or you want to offer to record one, read \`references/capture-decisions.md\`.
- If the user asks to implement something, say in a line that Explore does not implement. They can leave Explore and ask for the edit, or you can capture it as a change first. Do not push a change on a small edit. Implementation starts from the change's tasks after leaving Explore.`;

const PROJECT_RECOVERY = `# When there is no OpenSpec root

Use this when \`openspec list --json\` or \`openspec instructions create --json\` reports \`"root": null\`. Read the JSON even if the command exits non-zero. Do not retry or work around a missing root.

If a \`status\` message starts with \`Declared in\` or \`Invalid store declaration in\` and names the project's \`openspec/config.yaml\` (or \`config.yml\`), the project uses a store this machine cannot resolve. Show the user the \`message\` and \`fix\`. Stop before writing. Do not treat the project as uninitialized.

If the project does not use OpenSpec:

- If you selected Explore automatically and the user did not ask for OpenSpec or this skill, help them normally. Do not mention OpenSpec setup.
- If the user asked for OpenSpec or this skill, keep exploring the code. Mention the missing root in one line at the end of your reply, not at the start. Before writing anything, ask whether to initialize the project (\`openspec init\`), use an existing store (\`--store <id>\`), or continue without OpenSpec. Wait for their answer.

Never create an OpenSpec root as a side effect. Run \`openspec init\` only when the user asks. Do not create \`openspec/\` files by hand or run \`openspec new change\` without a root. After setup or store selection, check the root again before writing.
`;

const CREATE_CHANGE = `# Capture the conversation as a new change

Use this when the user asks to capture the discussion as a new change, or says yes to your offer to do that.

Create only the change and planning files the user requested or approved. Ask before expanding the scope. Follow the configured Create actions within normal tool permissions. Never implement code or change workflow configuration through those actions.

If a store is selected, keep \`--store <id>\` on every command below.

1. Run \`openspec instructions create --json\` and read \`root\`. If it is \`null\`, stop and read \`references/project-recovery.md\`. If an older CLI returns JSON without a \`root\` field, use \`openspec list --json\` for the check and continue without lifecycle actions.

   ${CREATE_BEFORE_CHECKPOINT}

2. Run \`openspec new change "<name>"\`. Never create a new change directory under \`openspec/changes/\` by hand. The command writes required metadata such as \`.openspec.yaml\`.

   ${CREATE_COMPLETED_CHECKPOINT}

3. If the user asked only to start a change, show \`openspec status --change "<name>"\` and stop.

4. Run \`openspec status --change "<name>" --json\`. Write the requested artifacts in dependency order. Leave artifacts that are already \`done\` or \`skipped\` alone.
   - If an artifact is \`blocked\`, check every missing dependency. For each missing prerequisite, read \`openspec instructions "<prerequisite-id>" --change "<name>" --json\`. Skip it only if its own \`instruction\` makes it conditional and that condition does not apply. Tell the user and remember the skip.
   - If a required dependency is still missing, do not write the blocked artifact. Ask before creating any required file the user did not request. Continue despite \`blocked\` only if all remaining missing dependencies were deliberately skipped.
   - Run \`openspec instructions "<artifact-id>" --change "<name>" --json\` before writing. If it reports \`skipped: true\`, do not create the file. If its own instruction makes it conditional and the condition does not apply, skip it, tell the user, and remember the skip.
   - Follow the \`template\` and \`instruction\`. Read completed files listed in \`dependencies\`. Follow \`context\` and \`rules\` without copying them into the file.
   - The output path is \`resolvedOutputPath\`. If it is a glob, choose a concrete path that matches it inside \`changeRoot\`. Check that the path stays inside \`changeRoot\` after resolving symlinks in its parents and the file itself if it exists. If it does not, stop and tell the user.
   - If the instruction delegates writing to a skill or command, use it only if it can write the artifact to that path within the approved scope and Explore's boundaries, and stop and tell the user if it cannot. Otherwise write the artifact to that output path.
   - Verify the file exists and check status again.

Stop when the requested artifacts are written or skipped. Tell the user what is left to plan, and that implementation starts from the change's tasks after they leave Explore. Do not implement anything.
`;

const CAPTURE_DECISIONS = `# Record a decision in an existing change

Use this when the user asks to record a decision in an existing change, or you want to offer to record one.

If a store is selected, keep \`--store <id>\` on every command below.

1. Run \`openspec status --change "<name>" --json\`. Use \`artifactPaths\` to find the schema's artifacts and their existing files. Respect \`changeRoot\` and \`actionContext\`.

2. Choose the file that fits the decision. These are examples for the default spec-driven schema. For other schemas, use the artifacts that schema defines.

   | Decision | File |
   |---|---|
   | New or changed requirement | \`specs/<capability-path>/spec.md\` |
   | Design decision | \`design.md\` |
   | Scope change | \`proposal.md\` |
   | New work | \`tasks.md\` |

   \`<capability-path>\` is relative to \`specs/\`, for example \`identity/user-auth\`. Keep the full path of an existing capability. Follow the project's organization for new capabilities.

   A decision can make other files in the change wrong. When the user asks you to record it in the change, update every file it contradicts, so the change agrees with itself.

3. If the user asked for the edit, proceed within that scope. Otherwise, name the file and the proposed edit, ask a direct yes/no question, and wait for a separate reply. If they decline, move on.

4. Edit the relevant files from \`artifactPaths.<artifact>.existingOutputPaths\`. Leave unrelated content alone. Do not write to an artifact that status marks \`skipped\`.
   - If you need to create a file, run \`openspec instructions "<artifact-id>" --change "<name>" --json\`. If it reports \`skipped: true\`, stop and explain why you cannot create it.
   - Follow the returned \`template\`, \`instruction\`, \`context\`, and \`rules\`. Use \`resolvedOutputPath\`. If it is a glob, choose a concrete path that matches it inside \`changeRoot\`. Check that the path stays inside \`changeRoot\` after resolving symlinks in its parents and the file itself if it exists. If it does not, stop and tell the user.

Tell the user what changed. Do not implement anything.
`;

const REFERENCES = {
  'capture-decisions.md': CAPTURE_DECISIONS,
  'create-change.md': CREATE_CHANGE,
  'project-recovery.md': PROJECT_RECOVERY,
};

export function getExploreSkillTemplate(): SkillTemplate {
  return {
    name: 'openspec-explore',
    description: 'Explore ideas, investigate problems, and clarify requirements using OpenSpec. Use when the user wants to think through a change without implementing it, or says "openspec explore" or "opsx explore".',
    instructions: INSTRUCTIONS,
    references: REFERENCES,
    license: 'MIT',
    compatibility: 'Requires openspec CLI.',
    metadata: { author: 'openspec', version: '1.0' },
  };
}

/**
 * OpenSpec no longer installs command files. This text is only compared with
 * command files on disk during cleanup. A command is a single file, so the
 * references follow the instructions. The `**Input**:` line is where the
 * command adapters place the invocation arguments.
 */
const COMMAND_INPUT =
  '**Input**: The argument after `/opsx:explore` is whatever the user wants to think about: an idea, a problem, the name of a change, or nothing.';

export function getOpsxExploreCommandTemplate(): CommandTemplate {
  return {
    name: 'OPSX: Explore',
    description: 'Enter explore mode - think through ideas, investigate problems, clarify requirements',
    category: 'Workflow',
    tags: ['workflow', 'explore', 'experimental', 'thinking'],
    content: [INSTRUCTIONS, COMMAND_INPUT, ...Object.values(REFERENCES)].join('\n\n'),
  };
}
