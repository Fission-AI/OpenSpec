# Capture the conversation as a new change

Use this when the user asks to capture the discussion as a new change, or says yes to your offer to do that.

A user's request to capture a new change confirms creation and the artifacts they requested. An accepted offer confirms only what you offered. Once creation is confirmed, follow the configured Create actions within normal tool permissions. Outside those actions, write only the confirmed change artifacts. Ask before expanding the capture scope. Never implement code in Explore, even when a lifecycle action says to.

If the user named a store, add `--store <id>` to every command below.

1. Run `openspec instructions create --json` and read `root`. If it is `null`, stop and read `references/project-recovery.md`. If an older CLI returns JSON without a `root` field, use `openspec list --json` for the check and continue without lifecycle actions.

   If `lifecycleError` is present, report its `issues` and `fix` and stop before creating any files. If `lifecycle.before` is present, handle those actions once following `lifecycle.handling`.

2. Run `openspec new change "<name>"`. Never create a new change directory under `openspec/changes/` by hand. The command writes required metadata such as `.openspec.yaml`.

   If `openspec new change` fails, report the error and stop. Otherwise, handle `lifecycle.completed` once from the earlier response, following `lifecycle.handling`, before writing any planning artifacts. If an action fails, keep the change and report what happened. If the user asks to retry, check what the action already did.

3. If the user asked only to start a change, show `openspec status --change "<name>"` and stop.

4. Write each requested artifact, in the dependency order `openspec status --change "<name>" --json` reports:
   - Run `openspec instructions "<artifact-id>" --change "<name>" --json` and follow its `template` and `instruction`. Read the finished files listed in `dependencies`. Apply `context` and `rules` as constraints without copying them into the artifact.
   - If the `instruction` makes the artifact conditional and the condition does not apply to this change, skip it and tell the user.
   - The output path is `resolvedOutputPath`. When that is a glob, use the instruction to choose a concrete path inside `changeRoot` and verify it remains inside `changeRoot` after resolving symlinks, both in its parent directories and in the file itself if it already exists. If it does not, stop and tell the user.
   - If the instruction delegates creation to a specific skill or command, invoke it only if it can write the artifact to that output path, and stop and tell the user if it cannot. Otherwise write the artifact to that output path.
   - Verify the file exists at that output path, then check status again.

5. A requested artifact may be `blocked` by a prerequisite the user did not ask for. Run `openspec instructions "<prerequisite-id>" --change "<name>" --json` for it. If its `instruction` makes it conditional and the condition does not apply to this change, skip it and tell the user. Then, only if skipped conditional prerequisites are the requested artifact's sole missing dependencies, run `openspec instructions` for it despite the blocked status and write it. In every other case, explain the dependency and ask before expanding the capture. Do not create an unrequested prerequisite unless the user approves.

Stop when what was asked for is written. Tell the user what is left: the remaining planning artifacts, and that implementation starts from the change's tasks after they leave Explore. Capturing artifacts never starts implementing them.
