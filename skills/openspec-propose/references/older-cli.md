# Older CLI

If the JSON has no `root` field, the CLI predates `instructions create` and reports a change or artifact error instead. Run `openspec context --json` the same way, apply the root checks above to its result, and continue without early project context or lifecycle actions. Each artifact's instructions still carry `context`.

`lifecycle` or `lifecycleError`: Older CLIs omit both. When both are absent, skip the lifecycle checkpoints.