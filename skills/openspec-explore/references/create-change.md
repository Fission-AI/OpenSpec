# Create a new change

Create the change and only the artifacts the user requested or accepted.

1. Run `openspec instructions create --json`. If it returns `lifecycleError`, report its `issues` and `fix` and stop before creating any files. If it returns `lifecycle`, follow `lifecycle.handling` for the actions before and after the next step. If an action fails, keep the change and report what happened. Before any retry, check what the action already did.
2. Run `openspec new change "<name>"`. If it fails, report the error and stop.
3. For each requested artifact, in dependency order, run `openspec instructions "<artifact-id>" --change "<name>" --json` and follow its `instruction` and `template`. Apply its `context` and `rules` without copying them into the artifact. Write it at `resolvedOutputPath`. When that is a glob, choose a concrete path inside `changeRoot` and verify it remains inside `changeRoot` after resolving symlinks; if it does not, stop and tell the user.

Skip an artifact when its own `instruction` says it is not needed for this change, and tell the user. An artifact `blocked` only by skipped ones can still be written. If a requested artifact is `blocked` by one the user did not request, explain the dependency and ask before creating it.

Stop when `openspec status --change "<name>" --json` shows every requested artifact `done`, or skipped as above. Say what planning is left, and that implementation starts from the tasks after leaving Explore.