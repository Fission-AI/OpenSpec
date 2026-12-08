/**
 * Shared project-root guidance for skill templates (workflow skills and the
 * router).
 *
 * Generated skills and commands are installed once per machine, so they are
 * offered in every repository the agent opens - including repositories that
 * never ran `openspec init`.
 *
 * `openspec list --json` (or `openspec instructions create --json` for creation
 * workflows) checks for a root without creating one.
 *
 * If no root is resolved, distinguish a broken OpenSpec configuration
 * (`resolution.state === "broken"`, or older-CLI `Declared in` /
 * `Invalid store declaration in` messages) from an unconfigured directory.
 * In the unconfigured case, auto-selected skills get out of the way; explicit
 * requests can inspect existing roots read-only via `openspec roots --changes --json`
 * when looking for an external root/change, or ask how to proceed (#1645, #2363, #2364).
 */
function buildProjectRootGuard(options: {
  leadIn: string;
  stopAction: string;
}): string {
  return `**Project check:** ${options.leadIn} run \`openspec list --json\` (with \`--root <path>\` or \`--store <id>\` when targeting a non-local root). Read the JSON even if the command exits non-zero.

If \`root\` is an object, continue. If \`"root": null\`, inspect \`resolution\` and \`status\` before assuming the project is uninitialized. Commands such as \`openspec new change\` can create a root as a side effect.

If \`resolution.state\` is \`"broken"\` (or, on older CLIs without \`resolution\`, a \`status\` error message starts with \`Declared in\` or \`Invalid store declaration in\`), OpenSpec is configured or explicitly targeted here, but resolution failed. ${options.stopAction} and show the user that error's \`message\` and \`fix\`. Do not treat it as uninitialized and do not follow the branches below.

Otherwise (\`resolution.state\` is \`"unconfigured"\` or no root is configured), what happens next depends on how this workflow was reached:

- **Auto-selected**: you chose this workflow yourself, without the user naming OpenSpec, naming this skill, or invoking this skill by name. Stop using OpenSpec and answer the request normally, as you would with no OpenSpec installed. Do not ask them to set anything up and do not mention OpenSpec setup.
- **Explicit OpenSpec request**: the user named OpenSpec, named this skill, or invoked this skill by name. If they asked to inspect existing roots/changes or named a root or change that may live elsewhere, run \`openspec roots --changes --json\` (read-only) first so you can name concrete roots or resume in the right location. Otherwise, ${options.stopAction.toLowerCase()} and ask how to proceed: set this project up (\`openspec init\`), target an existing root or store (\`openspec roots --json\`, then \`--root <path>\` or \`--store <id>\`), or continue without OpenSpec for this request. Wait for their answer.

In both branches, never create the root as a side effect: do not run \`openspec init\` until the user asks for it, do not hand-create \`openspec/\` files, and do not let a command create it.`;
}

export const PROJECT_ROOT_GUARD = buildProjectRootGuard({
  leadIn:
    'These steps expect a project that already uses OpenSpec. Before the first step that writes anything (`new change`, `archive`, `sync specs`, or authoring an artifact file), confirm the project has a root (unless a step below performs this check):',
  stopAction: 'Stop before writing',
});

export const ROUTER_PROJECT_ROOT_GUARD = buildProjectRootGuard({
  leadIn:
    'General help, setup, and troubleshooting (`references/answers.md`) do not require a project root. For project-specific requests, check the root before answering, deciding whether OpenSpec applies, or choosing a workflow (when the user explicitly asks across multiple roots/worktrees or names an external root, `openspec roots --changes --json` also returns `resolution` so you can skip a separate `list` call):',
  stopAction: 'Stop',
});
