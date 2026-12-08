/**
 * Shared project-root guidance for skill templates (workflow skills and the
 * router).
 *
 * Generated skills and commands are installed once per machine, so they are
 * offered in every repository the agent opens - including repositories that
 * never ran `openspec init`. Nothing stops the workflow there: `openspec new
 * change` falls back to an implicit root and creates `openspec/` in whatever
 * directory the agent happens to be in.
 *
 * `openspec list --json` is the check because it refuses to fabricate an
 * implicit root: it reports `root: null` both when nothing is set up and when
 * only stores are registered.
 *
 * Workflow skills run the check before their first write (`PROJECT_ROOT_GUARD`).
 * The router writes nothing itself, so it runs the same check before
 * project-specific requests (status lookups, deciding whether OpenSpec applies,
 * or routing to a skill) while letting general help, setup, and troubleshooting
 * questions (`references/answers.md`) answer directly (`ROUTER_PROJECT_ROOT_GUARD`).
 *
 * What follows the check depends on how the skill was reached, because the two
 * cases want opposite things (#1645). A skill the model picked on its own in an
 * unrelated repository must get out of the way: the user asked for help, not
 * for OpenSpec, and answering with a setup menu is the reported bug. A user who
 * named OpenSpec, named the skill, or invoked it by name is owed an answer
 * about OpenSpec, so that case stops and asks.
 *
 * Invoking a skill by name is an explicit request, so it falls in the second
 * branch.
 */
function buildProjectRootGuard(options: {
  leadIn: string;
  stopAction: string;
  explicitStopAction: string;
}): string {
  return `**Project check:** ${options.leadIn} run \`openspec list --json\` (with \`--store <id>\` when a store is selected, since the store is then the root) and read \`root\`. A root object means the project is set up. \`"root": null\` means it is not - there is no \`openspec/\` directory here, and a write such as \`openspec new change\` would create one as a side effect. The command also exits non-zero, which is that answer rather than a broken CLI, so read the JSON instead of retrying or working around it.

One \`"root": null\` is not about setup: when a \`status\` error message starts with \`Declared in\` or \`Invalid store declaration in\` and names this project's \`openspec/config.yaml\` (or \`config.yml\`), the project does use OpenSpec through a store it declares, which this machine cannot resolve (the store is not registered, or the \`store:\` line is malformed). Do not treat it as uninitialized and skip the branches below: ${options.stopAction} and show the user that error's \`message\` and \`fix\`.

Otherwise, with no root, what happens next depends on how this workflow was reached:

- **Auto-selected**: you chose this workflow yourself, without the user naming OpenSpec, naming this skill, or invoking this skill by name. Stop using OpenSpec and answer the request normally, as you would with no OpenSpec installed. Do not ask them to set anything up and do not mention OpenSpec setup.
- **Explicit OpenSpec request**: the user named OpenSpec, named this skill, or invoked this skill by name. ${options.explicitStopAction} and ask how to proceed: set this project up (\`openspec init\`), target a store they already have (\`--store <id>\`), or continue without OpenSpec for this request. Wait for their answer.

In both branches, never create the root as a side effect: do not run \`openspec init\` until the user asks for it, do not hand-create \`openspec/\` files, and do not let a command create it.`;
}

export const PROJECT_ROOT_GUARD = buildProjectRootGuard({
  leadIn:
    'These steps expect a project that already uses OpenSpec. Before the first step that writes anything (`new change`, `archive`, `sync specs`, or authoring an artifact file), confirm the project has a root:',
  stopAction: 'stop before writing',
  explicitStopAction: 'Stop before writing',
});

export const ROUTER_PROJECT_ROOT_GUARD = buildProjectRootGuard({
  leadIn:
    'General questions about how OpenSpec works, setup, or troubleshooting (`references/answers.md`) do not need a project root - answer them directly. For project-specific requests (checking where things stand, deciding whether OpenSpec applies, or picking a workflow skill), confirm the project has a root first:',
  stopAction: 'stop',
  explicitStopAction: 'Stop',
});
