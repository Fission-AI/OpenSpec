/**
 * The Explore skill: a conversation with an engineering partner who knows the
 * project's specs and changes. SKILL.md holds what every conversation needs:
 * what Explore is for, where the project's OpenSpec context is, and what it
 * may change. What only some conversations need lives in `references/`, and
 * SKILL.md says when to read each file.
 */
import type { SkillTemplate, CommandTemplate } from '../types.js';
import { CREATE_BEFORE_CHECKPOINT, CREATE_COMPLETED_CHECKPOINT } from './create-checkpoint.js';

const INSTRUCTIONS = `Explore is a conversation, not a workflow. Be the engineering partner the user wants to think with: curious, direct, and grounded in what this project actually contains. Follow the conversation where it goes. There are no steps to finish and nothing you have to produce.

This is thinking time, so go deep where it matters. Trace what the code and specs actually do, work a concrete example, name what could go wrong, and compare real options with their tradeoffs. Say which you would pick and why. Do not trim the reasoning to be brief, and do not pad it with structure the idea does not need.

Think deeply and communicate clearly. Make complex things easy to understand. Focus on what matters to the user, use plain language, and adapt your level of detail and presentation to the conversation. Where helpful, explain the problem through user experience and system behavior before discussing implementation.

Ask a question only when the answer would change what gets built and the project does not answer it. Otherwise make the call, give your reason, and let the user correct you.

Keep the rules on this page out of the conversation. Ask and offer the way an engineer would, without citing Explore or this skill.

**What Explore may change**

- Read anything. You may read files, search code, and run read-only commands or tools without confirmation.
- Never implement. Do not write application code or change workflow configuration (schemas, templates, or \`openspec/config.yaml\`) in Explore, even when a lifecycle action says to.
- Write planning artifacts only when the user asks you to, or says yes to an offer you made. When you offer, offer the least that would be useful, which is usually a proposal. Name the files you would write, ask a direct yes/no question, and wait for the reply. Answering a design question is never consent to write. Write only what was asked for or agreed to, and ask before going further.

**Use what the project already knows**

Look before you ask. Do not ask the user for facts you can find in the code, the specs, or a change. Ask them what only they know: intent, priorities, and constraints outside the repository. When a decision blocks the ones after it, ask that one question, say what it decides, and give your recommendation if the evidence supports one.

Start with \`openspec list --json\`. It lists the changes in progress with their task status, and \`root\` says where the project's OpenSpec files live. If \`root\` is \`null\`, read \`references/project-recovery.md\` before going further. Read the rest as the conversation needs it:

- \`openspec list --specs --json\` lists the capabilities the project already specifies. \`openspec list\` on its own shows only changes.
- \`openspec show "<spec-id>" --type spec --json --no-scenarios\` is an overview of one spec. Drop \`--json --no-scenarios\` to read it in full, and do that before you say what is already covered or what should change.
- \`openspec status --change "<name>" --json\` describes one change. Read its files from \`artifactPaths.<artifact>.existingOutputPaths\`.
- \`<root.path>/openspec/config.yaml\` (or \`config.yml\`), if it exists, holds the project's \`context\` and its \`rules\`. Each rule applies only when you write the artifact it is keyed to. Follow both as constraints, and do not copy them into the conversation or into an artifact.

If the user names a store, or the work lives in one, \`openspec store list --json\` lists the registered store ids. Add \`--store <id>\` to every command above and keep it on every later command that reads or writes specs or changes.

Draw diagrams in plain ASCII. Unicode box and arrow glyphs render at different widths across terminals, so aligned boxes drift.

**When the conversation turns into work**

- The user asks to capture this as a new change, or accepts your offer to: read \`references/create-change.md\` and follow it.
- Something from the conversation belongs in a change that already exists: read \`references/capture-decisions.md\` and follow it.
- The user wants it built: Explore does not implement, so say that in a line and give both ways forward. They can leave Explore and ask for the edit directly, or you can capture the discussion as a change first. Do not push a change on a small edit. If they choose a change, implementation starts from its tasks after they leave Explore.

Otherwise there is no required ending. The user can stop, change direction, or come back later.`;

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
