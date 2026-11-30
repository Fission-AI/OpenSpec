# Proposal

## Why

Teams want repeatable, project-level agent instructions that attach to key moments in a change's life (before creating a change, around apply and archive, plus project-defined moments), and a way to say which actions an agent should just do and which it should offer to the user. Today the only options are free-form `rules` and `operations.*.guidance`, which have no named hooks and no automatic-versus-suggested distinction. This change lays the foundation: declaring, validating, inspecting, and delivering lifecycle actions.

## What Changes

- Add an optional `lifecycle:` block to `openspec/config.yaml` with `actions` (reusable, named instructions) and `triggers` (which action runs at which hook, in `auto` or `suggest` mode).
- Five built-in hooks: `change.create.before`, `change.apply.before`, `change.apply.completed`, `change.archive.before`, `change.archive.completed`; custom hooks use `custom.<kebab-segment>[.<kebab-segment>...]`.
- Strict validation of the block with config-path error messages. A malformed `lifecycle:` block never breaks unrelated commands.
- New read-only command `openspec lifecycle actions [--at <hook>] [--store <id>] [--json]`.
- `openspec instructions create [--store <id>] [--json]` returns project context and lifecycle actions before a change exists; `instructions create|apply|archive --json` carry optional `lifecycle` or non-fatal `lifecycleError`.
- `openspec validate --all` reports a `config/lifecycle` item when `lifecycle:` is present.
- Projects without `lifecycle:` behave exactly as today (no new fields, no new items, no new output).

Out of scope: policy enforcement (`policy` is rejected as unsupported), native shell command execution, persistent action state, and rewriting skill checkpoint prose.

## Capabilities

### New Capabilities
- `lifecycle-config`: the `lifecycle:` config contract, hook names, strict validation, and root resolution (including store and pointer configs).
- `lifecycle-actions-cli`: the read-only `openspec lifecycle actions` lookup.

### Modified Capabilities
- `cli-artifact-workflow`: `openspec instructions create` and lifecycle delivery on `instructions create|apply|archive`.
- `cli-validate`: `config/lifecycle` item in `validate --all`.

## Impact

- `src/core/project-config.ts` (or a new `src/core/lifecycle-config.ts`) for parsing/validation; `src/core/root-selection.ts` for resolved-root config access.
- `src/commands/workflow/instructions.ts`, `src/cli/index.ts` (new `lifecycle` command, `instructions create`), new `src/commands/lifecycle.ts`, `src/commands/validate.ts`.
- Shell completion registry, docs, and tests. No new dependencies; duplicate-YAML-key detection uses the existing `yaml` package's document API.
