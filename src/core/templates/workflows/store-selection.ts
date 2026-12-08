/**
 * Shared planning-root guidance for skill template workflows.
 *
 * Interpolated into every workflow's instructions so generated skills
 * consistently teach root discovery (`openspec context --all --json`),
 * explicit targeting (`--root <path>` / `--store <id>`), and Git worktree
 * isolation for shared external planning repositories.
 */
export const STORE_SELECTION_GUIDANCE = `**Planning root:** Commands use the nearest local \`openspec/\` root by default. To target another root or store, pass \`--root <path>\` or \`--store <id>\` on \`new change\`, \`status\`, \`instructions\`, \`lifecycle actions\`, \`list\`, \`show\`, \`validate\`, \`archive\`, \`doctor\`, \`context\`, \`schemas\`, \`view\` and keep it sticky on follow-ups (unscoped examples below are shorthand; CLI hints already carry it). Run \`openspec context --all --json\` when multiple planning locations may exist, no local \`openspec/\` is present, or finding an existing change across checkouts or worktrees. For new independent work in a shared external Git repo, create a Git worktree at an absolute path outside the repo (e.g., \`git -C <repo> worktree add <repo>-<change> -b <branch>\`) and pass \`--root <repo>-<change>\` on every command; to continue a change, pass its \`rootPath\` with \`--root\`. Ask one plain-language question when ambiguous; stop on missing or unhealthy roots.`;
