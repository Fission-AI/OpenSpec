# Capture the conversation as a new change

Use this when the user asks to capture the discussion as a new change, or says yes to your offer to do that.

Create only the change and planning files the user requested or approved. Ask before expanding the scope. Follow the configured Create actions within normal tool permissions. Never implement code or change workflow configuration through those actions.

If a store is selected, keep `--store <id>` on every command below.

1. Run `openspec instructions create --json` and read `root`. If it is `null`, stop and read `references/project-recovery.md`. If an older CLI returns JSON without a `root` field, use `openspec list --json` for the check and continue without lifecycle actions.

   If `lifecycleError` is present, report its `issues` and `fix` and stop before creating any files. If `lifecycle.before` is present, handle those actions once following `lifecycle.handling`.

2. Run `openspec new change "<name>"`. Never create a new change directory under `openspec/changes/` by hand. The command writes required metadata such as `.openspec.yaml`.

   If `openspec new change` fails, report the error and stop. Otherwise, handle `lifecycle.completed` once from the earlier response, following `lifecycle.handling`, before writing any planning artifacts. If an action fails, keep the change and report what happened. If the user asks to retry, check what the action already did.

3. If the user asked only to start a change, show `openspec status --change "<name>"` and stop.

4. Run `openspec status --change "<name>" --json`. Write the requested artifacts in dependency order. Leave artifacts that are already `done` or `skipped` alone.
   - If an artifact is `blocked`, check every missing dependency. For each missing prerequisite, read `openspec instructions "<prerequisite-id>" --change "<name>" --json`. Skip it only if its own `instruction` makes it conditional and that condition does not apply. Tell the user and remember the skip.
   - If a required dependency is still missing, do not write the blocked artifact. Ask before creating any required file the user did not request. Continue despite `blocked` only if all remaining missing dependencies were deliberately skipped.
   - Run `openspec instructions "<artifact-id>" --change "<name>" --json` before writing. If it reports `skipped: true`, do not create the file. If its own instruction makes it conditional and the condition does not apply, skip it, tell the user, and remember the skip.
   - Follow the `template` and `instruction`. Read completed files listed in `dependencies`. Follow `context` and `rules` without copying them into the file.
   - The output path is `resolvedOutputPath`. If it is a glob, choose a concrete path that matches it inside `changeRoot`. Check that the path stays inside `changeRoot` after resolving symlinks in its parents and the file itself if it exists. If it does not, stop and tell the user.
   - If the instruction delegates writing to a skill or command, use it only if it can write the artifact to that path within the approved scope and Explore's boundaries, and stop and tell the user if it cannot. Otherwise write the artifact to that output path.
   - Verify the file exists and check status again.

Stop when the requested artifacts are written or skipped. Tell the user what is left to plan, and that implementation starts from the change's tasks after they leave Explore. Do not implement anything.
