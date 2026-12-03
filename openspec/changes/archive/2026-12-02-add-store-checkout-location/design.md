## Decisions

- **The project config carries the path.** It is already the file that names the store, it is committed, and a Git worktree checks it out with the code, so every worktree gets the declaration without a setup step. A separate binding file or a `store bind` command would add state that tools copying ignored files between worktrees duplicate verbatim.
- **Relative to the directory holding `openspec/`.** The same committed line then points at a different folder in each worktree. Absolute paths are accepted for a copy kept elsewhere.
- **No fallback from a declared path.** A missing or wrong copy is an error. Falling back to the registry would silently write into the shared checkout, which is the failure this change removes.
- **Resolution order: declared path, enclosing checkout, registry.** `--store <id>` and the `store:` pointer go through the same order, so the flag agents repeat stays correct.
- **Resolution stays read-only.** The CLI prints the `git worktree add` or `git clone` command and the agent or person runs it. The branch follows the project's branch. A branch another worktree holds gets a project-prefixed name, because Git refuses one branch in two worktrees.
- **Only new sources are reported.** `store_location` is omitted for registry lookups, so existing JSON output keeps its exact shape.

## Risks

- `git worktree remove` deletes an ignored nested copy without a warning. Uncommitted plans in it are lost. The stores guide says to commit first.
- A nested copy that is not ignored is picked up by `git add` as an embedded repository. `openspec doctor` warns and names the ignore line.
