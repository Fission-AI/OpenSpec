/**
 * Shared root-selection guidance for skill template workflows.
 *
 * Kept intentionally concise so single-repo users pay minimal prompt budget
 * while agents working across external roots, stores, or Git worktrees still
 * get sticky selector discipline. Detailed multi-root and worktree guidance
 * lives conditionally in the router's `references/external-roots.md`.
 */
export const STORE_SELECTION_GUIDANCE = `**Root selection:** By default, commands target the nearest local \`openspec/\` root (or its declared \`store:\` pointer). To target another planning location, registered store, or Git worktree, run \`openspec roots --json\` to discover roots and pass \`--root <path>\` (or \`--store <id>\` for a registered alias) on every root-aware command, keeping the chosen flag sticky on follow-ups. Command hints already carry the active flag.`;
