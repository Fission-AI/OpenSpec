# Record a decision in an existing change

Use this when something from the conversation belongs in a change that already exists: the user asks you to record it, or a decision was made that changes the plan and you want to offer.

If the user named a store, add `--store <id>` to every command below.

1. Run `openspec status --change "<name>" --json`. `artifactPaths` lists the artifacts this change's schema defines and the files that exist for each.

2. Pick the artifact the insight belongs in. The files below are the default spec-driven schema's. With another schema, capture each insight in whichever artifact from `artifactPaths` fits it, and name that artifact in your offer. Never create an artifact the schema does not define.

   A decision can make other artifacts in the change wrong. When the user asks you to record it in the change, update every artifact it contradicts, so the change agrees with itself.

   | Insight | Where it goes |
   |---|---|
   | A requirement is new or has changed | `specs/<capability-path>/spec.md` |
   | A design decision was made | `design.md` |
   | The scope changed | `proposal.md` |
   | New work was identified | `tasks.md` |

   `<capability-path>` is the spec directory relative to `specs/`, such as `user-auth` or `identity/user-auth`. Preserve an existing capability's full path and follow the project's established organization for new capabilities.

3. If the user asked you to record it, that is your confirmation for what they named. If it is your idea, name each file and what you would change, ask a direct yes/no question, and wait for the reply. If they decline, move on.

4. Make those edits and leave the rest of each file as it is. If the artifact has no file yet, run `openspec instructions "<artifact-id>" --change "<name>" --json` and follow its `template`, `instruction`, and `rules`. The output path is `resolvedOutputPath`. When that is a glob, choose a concrete path inside `changeRoot` and verify it remains inside `changeRoot` after resolving symlinks, both in its parent directories and in the file itself if it already exists. If it does not, stop and tell the user.

Say what you changed. Recording a decision never starts implementing it.
