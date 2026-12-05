# Where things stand

Use this when the user asks where things stand or what to do next. Look before you answer:

- `openspec context --all --json` discovers all available planning locations (local repo and registered stores), their specs, and active changes across checkouts and Git worktrees, with each change's `rootPath`.
- `openspec list --json` lists the changes in progress for a single root.
- `openspec status --change "<name>" --json` shows which parts of a change's plan exist and what comes next. `openspec status --all --json` does this for every change.
- `openspec show "<name>"` prints a change or a spec.
- When targeting another root or registered store, add `--root <path>` or `--store <id>` to `list`, `status`, and `show`.

Say where things stand in a sentence or two, name the next step and the skill that does it, and offer to do it. Do not start it until they say so.
