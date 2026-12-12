## Why

Creation is the only operation without a completion hook, and only New and Propose currently handle actions before creation. Users should be able to run custom actions before and after creating a change, regardless of which workflow they use. See [#2330](https://github.com/Fission-AI/OpenSpec/issues/2330).

## What Changes

- Handle `change.create.before` and `change.create.completed` in every built-in workflow that creates a change. Completion happens after successful scaffolding, before the first planning artifact.
- Use the existing Create instruction read, trigger order, and `suggest` and `auto` modes. Skip Create when resuming an existing change.
- Have Onboard use the Apply workflow for implementation. Align single and bulk Archive so a cancelled archive skips its before actions. Document when each lifecycle hook runs.

## Capabilities

### Modified Capabilities

- `lifecycle-actions`: deliver both Create checkpoints and define where built-in workflows handle them.
- `opsx-new-skill` and `opsx-propose-skill`: handle completion before showing or writing the first artifact.
- `opsx-onboard-skill`: follow the Apply workflow during the tutorial.
- `opsx-archive-skill`: handle before actions after the archive choice and preflight checks.

## Impact

The CLI, five creating workflows and the router's setup reference change. Projects using lifecycle actions need a supporting CLI and refreshed skills. The lifecycle guide and reference updates ship with the [2.3.0 documentation](https://github.com/Fission-AI/OpenSpec/pull/2308).
