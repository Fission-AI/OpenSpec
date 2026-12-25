# Project configuration

> Make the workflows plan changes the way you want with a few lines in config.yaml.

## Save a rule for future changes

Ask your coding agent to save a rule in `openspec/config.yaml`.

> /openspec Save a project rule for future changes. When a change affects the UI, include a Playwright test in the task list.

Review the config diff before committing it. The agent should add the instruction under [`rules.tasks`](#rules) and preserve your other settings.

If the agent is working in a [store](../multi-repo/stores.md), the rule applies to changes in that store. The agent asks before editing shared guidance unless your request already covers the whole store.

### Check that the rule took effect

The next time you ask the agent to propose a UI change, look for the test in `tasks.md`. Saving a rule leaves existing task lists as they are.

If the test is missing, ask the agent to check the instructions OpenSpec returned for `tasks` in that change.

- **The rule is there.** Ask the agent to revise the task list.
- **The rule is missing.** Ask the agent to check which config file and artifact ID the change is using.

For a rule that applies to one change, include it in your request for that change.

## The fields

Four fields shape what the agent receives. Each field's exact contract (types, limits, validation) is in [Project configuration (config.yaml)](../reference/configuration/config-yaml.md).

| Field | What it does | Injected into |
|---|---|---|
| `context` | Shared constraints | Every artifact, `create`, `apply`, and `archive` |
| `rules` | Extra instructions for one artifact | Only that artifact's creation |
| `operations` | Guidance for how a workflow step is carried out | Only `apply` and `archive` |
| `lifecycle` | Add reusable, discrete actions at specific checkpoints. See [Lifecycle actions](lifecycle-actions.md). | Initial instructions for `create`, `apply`, and `archive` when actions match their hooks; custom hooks your own workflow retrieves |

### context

`context` is background the agent receives when it creates a change, drafts an artifact, applies tasks, or archives.

```yaml
context: |
  We ship cross-platform. Designs and tasks must cover Windows, macOS, and Linux
  Write all artifacts in Spanish
```

Use `context` for facts and constraints that should shape workflow output. Keep durable project documentation in the project's documentation files, and leave out anything the agent can learn by reading the code.

**Another language**: because context reaches every artifact, you can add `Write all artifacts in Spanish.` to instruct the agent to write proposal, spec, design, and tasks artifacts in Spanish.

### rules

`rules` attach to one artifact, keyed by artifact id. Each line is added to that artifact's built-in guidance:

```yaml
rules:
  proposal:
    - Keep proposals under 500 words
  tasks:
    - For UI changes, include a Playwright test in the task list
```

Keep each rule short and specific to its artifact.

### operations

`operations` guides how the agent carries out `apply` and `archive`, rather than what artifacts say:

```yaml
operations:
  apply:
    guidance:
      - Run the linter before marking a task complete
  archive:
    guidance:
      - Summarize what shipped before archiving
```

## When config.yaml isn't enough

Config adds instructions on top of the standard workflow, but it can't change which artifacts exist or how they're structured. When you want that level of control, or rules aren't steering behavior consistently, [fork a schema](schemas.md).
