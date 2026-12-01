## Why

Teams want to link a new change to their tracker as soon as it exists, even if they leave planning for later. Today only New and Propose handle pre-create actions, and no workflow handles actions after creation. See [#2330](https://github.com/Fission-AI/OpenSpec/issues/2330).

## What Changes

- Handle `change.create.before` and `change.create.completed` in every built-in workflow that creates a change. Completion happens after successful scaffolding, before the first planning artifact.
- Use the existing Create instruction read, trigger order, and `suggest` and `auto` modes. Skip Create when resuming an existing change.
- Have Onboard use the Apply workflow for its implementation phase. Align single and bulk archive so a cancelled archive skips its before actions. Document the operation boundaries and show how to link a tracker issue.

## Capabilities

### Modified Capabilities

- `lifecycle-actions`: deliver both Create checkpoints and define where built-in workflows handle them.
- `opsx-new-skill` and `opsx-propose-skill`: handle completion before showing or writing the first artifact.
- `opsx-onboard-skill`: follow the Apply workflow during the tutorial.
- `opsx-archive-skill`: handle before actions after the archive choice and preflight checks.

## Impact

The CLI, five creator skills and command templates, and the router's setup reference change. Projects using actions need a supporting CLI and refreshed skills. The lifecycle guide and tracker example ship with the [2.3.0 documentation](https://github.com/Fission-AI/OpenSpec/pull/2308).
