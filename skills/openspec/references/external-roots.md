# External roots, stores, and Git worktrees

Use this when planning lives outside the current checkout, spans multiple repos, or uses Git worktrees.

## Discovering roots

Run `openspec roots --json` (or `openspec roots --changes --specs --json`) for a read-only view of every root OpenSpec can see:

- `relationship: "current"` or `"declared"`: the active root for this directory.
- `relationship: "referenced"`: upstream roots declared in `openspec/config.yaml` `references:` (read-only context for this work).
- `relationship: "available"`: other registered roots on this machine. Do not assume an `available` root is relevant to the current task unless the user names it or asks for it.

## Targeting any root or worktree

- Pass `--root <path>` on any root-aware command (`list`, `show`, `status`, `instructions`, `new change`, `validate`, `archive`, `templates`, `schemas`, `doctor`, `lifecycle actions`, `view`) to target an exact directory or Git worktree directly — no registration required. Secondary Git worktrees must use `--root <worktree-path>` even when the parent repository has a `store_id` (since `--store <id>` always targets the registered primary checkout).
- Pass `--store <id>` to target a locally registered primary checkout alias (created with `openspec store register <path>`, which never modifies the target repository).
- `--root <path>` fails closed on config-only `store:` pointer repos so writes never silently redirect elsewhere.
- Keep the chosen `--root <path>` or `--store <id>` flag sticky on every follow-up command.

## Git worktrees and permissions

- OpenSpec is strictly read-only with respect to Git: it inspects worktrees and branches, and never runs `git worktree add`, `checkout`, `commit`, or `push`.
- Git and the user's coding tool own worktree creation and filesystem write boundaries. Many agent sandboxes allow reading external repos while blocking writes outside the workspace or blocking writes to `.git` (which prevents `git worktree add` even when a directory is added).
- If writing to an external root or creating a Git worktree is blocked by filesystem, tool, or sandbox permissions, stop and ask the user to grant write access or create the worktree themselves — do not work around permissions or write planning files into the wrong repo.
