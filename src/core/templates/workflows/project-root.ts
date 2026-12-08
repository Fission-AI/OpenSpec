/**
 * Shared project-root guidance for skill template workflows.
 *
 * Generated skills and commands are installed once per machine, so they are
 * offered in every repository the agent opens - including repositories that
 * never ran `openspec init`. Nothing stops the workflow there: `openspec new
 * change` falls back to an implicit root and creates `openspec/` in whatever
 * directory the agent happens to be in.
 *
 * This guidance is interpolated into every workflow so the agent checks for a
 * root before writing. `openspec list --json` is the check because it refuses
 * to fabricate an implicit root: it reports `root: null` both when nothing is
 * set up and when only stores are registered.
 *
 * What follows the check depends on how the workflow was reached, because the
 * two cases want opposite things (#1645). A skill the model picked on its own
 * in an unrelated repository must get out of the way: the user asked for help,
 * not for OpenSpec, and answering with a setup menu is the reported bug. A
 * user who named OpenSpec, named the skill, or invoked it by name is owed
 * an answer about OpenSpec, so that case stops and asks.
 *
 * Invoking a skill by name is an explicit request, so it falls in the second
 * branch.
 */
export const PROJECT_ROOT_GUARD = `**Project check:** Before writing anything (\`new change\`, \`archive\`, \`sync specs\`, or an artifact), run \`openspec list --json\` (with \`--root <path>\` or \`--store <id>\` when targeting another root) and check \`root\`. A \`"root": null\` response also exits non-zero—read the JSON rather than treating it as a broken CLI.

- **Broken store declaration**: if a JSON \`status\` error starts with \`Declared in\` or \`Invalid store declaration in\`, this project declares a store this machine cannot resolve. Stop before writing and show its \`message\` and \`fix\`.
- **Auto-selected** (no root, and you picked this skill without the user naming OpenSpec or invoking it): stop using OpenSpec and answer the request normally. Do not mention or ask about OpenSpec setup.
- **Explicit OpenSpec request** (no root, and the user named OpenSpec or invoked this skill): stop before writing and ask in plain language (without exposing raw CLI flags) whether to initialize this repo (\`openspec init\`), target an existing root/store (\`--root <path>\` / \`--store <id>\`), or continue without OpenSpec. Wait for their answer.

Never create a root as a side effect: do not run \`openspec init\`, hand-create \`openspec/\` files, or let a write command create one until the user asks.`;
