/**
 * Shared root-selection guidance for skill template workflows.
 *
 * Interpolated into every workflow skill so direct skill invocations and
 * router-dispatched flows share identical rules for discovery, relevance tiers,
 * sticky `--root`/`--store` addressing, and sandbox-honest worktree handling.
 */
export const STORE_SELECTION_GUIDANCE = `**Root selection:** By default, commands target the nearest local \`openspec/\` root (or its declared \`store:\` pointer). To discover roots, locate a change in another Git worktree or checkout, or target a registered alias, run \`openspec roots --changes --json\` — treat \`current\`, \`declared\`, and \`referenced\` roots as relevant to this repo, and ask before targeting an unrelated \`available\` root. Pass \`--root <path>\` (or \`--store <id>\` for a registered alias) on every root-aware command, keeping the chosen flag sticky on follow-ups (command hints already carry it). If writing to an external root or creating a Git worktree is blocked by tool permissions or sandbox rules, stop and ask the user instead of working around it.`;
