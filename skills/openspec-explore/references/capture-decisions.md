# Record a decision in an existing change

Use this when the user asks to record a decision in an existing change, or you want to offer to record one.

If a store is selected, keep `--store <id>` on every command below.

1. Run `openspec status --change "<name>" --json`. Use `artifactPaths` to find the schema's artifacts and their existing files. Respect `changeRoot` and `actionContext`.

2. Choose the file that fits the decision. These are examples for the default spec-driven schema. For other schemas, use the artifacts that schema defines.

   | Decision | File |
   |---|---|
   | New or changed requirement | `specs/<capability-path>/spec.md` |
   | Design decision | `design.md` |
   | Scope change | `proposal.md` |
   | New work | `tasks.md` |

   `<capability-path>` is relative to `specs/`, for example `identity/user-auth`. Keep the full path of an existing capability. Follow the project's organization for new capabilities.

   A decision can make other files in the change wrong. When the user asks you to record it in the change, update every file it contradicts, so the change agrees with itself.

3. If the user asked for the edit, proceed within that scope. Otherwise, name the file and the proposed edit, ask a direct yes/no question, and wait for a separate reply. If they decline, move on.

4. Edit the relevant files from `artifactPaths.<artifact>.existingOutputPaths`. Leave unrelated content alone. Do not write to an artifact that status marks `skipped`.
   - If you need to create a file, run `openspec instructions "<artifact-id>" --change "<name>" --json`. If it reports `skipped: true`, stop and explain why you cannot create it.
   - Follow the returned `template`, `instruction`, `context`, and `rules`. Use `resolvedOutputPath`. If it is a glob, choose a concrete path that matches it inside `changeRoot`. Check that the path stays inside `changeRoot` after resolving symlinks in its parents and the file itself if it exists. If it does not, stop and tell the user.

Tell the user what changed. Do not implement anything.
