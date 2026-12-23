# Older CLI

If the JSON has no `root` field, the CLI predates `instructions create` and reports a change or artifact error instead. Run `openspec context --json` the same way, apply step 2's root checks to its result, and continue without early project context or lifecycle actions. Each artifact's instructions still carry `context`.