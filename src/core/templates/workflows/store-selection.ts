/**
 * Shared store-selection guidance for skill template workflows.
 *
 * Interpolated into every workflow's instructions so generated skills
 * consistently teach when a store needs `--store <id>` and when the project's
 * own declaration already selects it.
 */
export const STORE_SELECTION_GUIDANCE = `**Store selection:** Run OpenSpec commands from the user's project directory. A store is a standalone OpenSpec repo. When the project's \`openspec/config.yaml\` declares its store, the CLI finds the right checkout of it by itself: add no flag, write planning artifacts at the paths the CLI returns, and write implementation in the project. If the user names a different store, run \`openspec store list --json\` to discover registered store ids, then pass \`--store <id>\` on the commands that read or write specs and changes (\`new change\`, \`status\`, \`instructions\`, \`lifecycle actions\`, \`list\`, \`show\`, \`validate\`, \`archive\`, \`doctor\`, \`context\`, \`schemas\`, \`view\`). Once selected, treat \`--store <id>\` as sticky for the rest of the workflow. Every unscoped example of those commands below is shorthand: before running it, append the flag. For example, run \`openspec status --change "<name>" --json --store "<id>"\`, not the unscoped form shown below. Other commands do not take the flag. Hints printed by commands already carry the flag; keep it on follow-ups. Without a store, commands act on the nearest local \`openspec/\` root.`;
