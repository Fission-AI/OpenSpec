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
 * `openspec list --json` checks for a root without creating one.
 *
 * Workflow skills check before writing. The router checks before answering
 * project-specific questions or choosing a workflow, but not for general help,
 * setup, or troubleshooting.
 *
 * The CLI owns recovery policy: a diagnostic's `recovery` field says whether
 * the agent carries out its `fix` or stops. That one rule comes first, so
 * skills need no branch per error code.
 *
 * If no root is resolved, distinguish a broken project-declared store from
 * a project that does not use OpenSpec. In the
 * latter case, auto-selected skills get out of the way; explicit requests ask
 * how to proceed (#1645).
 */
function buildProjectRootGuard(options: {
  leadIn: string;
  stopAction: string;
}): string {
  return `**Project check:** ${options.leadIn} run \`openspec list --json\` (with \`--store <id>\` when a store is selected). Read the JSON even if the command exits non-zero.

If an OpenSpec JSON error has \`recovery: agent\`, follow its \`fix\`, tell the user what you did, and retry the failed command. If recovery fails or requires permissions you don't have, stop and report the error. If \`recovery: user\`, stop and show the user the error and its fix.

If \`root\` is an object, continue. If \`"root": null\`, check the status before assuming the project is uninitialized. Commands such as \`openspec new change\` can create a root as a side effect.

If \`"root": null\` and a \`status\` error message starts with \`Declared in\` or \`Invalid store declaration in\` and names this project's \`openspec/config.yaml\` (or \`config.yml\`), the project uses OpenSpec but its declared store cannot be resolved. ${options.stopAction} and show the user that error's \`message\` and \`fix\`. Do not follow the branches below.

Otherwise, with no root, what happens next depends on how this workflow was reached:

- **Auto-selected**: you chose this workflow yourself, without the user naming OpenSpec, naming this skill, or invoking this skill by name. Stop using OpenSpec and answer the request normally, as you would with no OpenSpec installed. Do not ask them to set anything up and do not mention OpenSpec setup.
- **Explicit OpenSpec request**: the user named OpenSpec, named this skill, or invoked this skill by name. ${options.stopAction} and ask how to proceed: set this project up (\`openspec init\`), target a store they already have (\`--store <id>\`), or continue without OpenSpec for this request. Wait for their answer.

In both branches, never create the root as a side effect: do not run \`openspec init\` until the user asks for it, do not hand-create \`openspec/\` files, and do not let a command create it.`;
}

export const PROJECT_ROOT_GUARD = buildProjectRootGuard({
  leadIn:
    'These steps expect a project that already uses OpenSpec. Before the first step that writes anything (`new change`, `archive`, `sync specs`, or authoring an artifact file), confirm the project has a root:',
  stopAction: 'Stop before writing',
});

export const ROUTER_PROJECT_ROOT_GUARD = buildProjectRootGuard({
  leadIn:
    'General help, setup, and troubleshooting (`references/answers.md`) do not require a project root. For project-specific requests, check the root before answering, deciding whether OpenSpec applies, or choosing a workflow:',
  stopAction: 'Stop',
});
