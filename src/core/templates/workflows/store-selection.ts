/**
 * Shared planning-root guidance for skill template workflows.
 *
 * Interpolated into every workflow's instructions so generated skills
 * consistently teach root discovery (`openspec context --all --json`),
 * explicit targeting (`--root <path>` / `--store <id>`), and Git worktree
 * isolation for shared external planning repositories.
 */
export const STORE_SELECTION_GUIDANCE = `**Planning root:** Commands use the nearest local \`openspec/\` root by default. To target another root or registered store, pass \`--root <path>\` or \`--store <id>\` on \`new change\`, \`status\`, \`instructions\`, \`lifecycle actions\`, \`list\`, \`show\`, \`validate\`, \`archive\`, \`doctor\`, \`context\`, \`schemas\`, \`view\` and keep it sticky on follow-ups (unscoped examples below are shorthand; CLI hints already carry it). Run \`openspec context --all --json\` when multiple planning locations may exist, no local \`openspec/\` is present, or you need to find an existing change across locations. For independent work in a shared external Git repo, create a Git worktree (\`git -C <repo> worktree add <path> -b <branch>\`) and pass \`--root <path>\`; to continue an existing change, target its \`rootPath\` with \`--root\`. Ask one plain-language question only when multiple locations or changes are genuinely ambiguous, and stop on missing or unhealthy roots rather than writing elsewhere.`;
