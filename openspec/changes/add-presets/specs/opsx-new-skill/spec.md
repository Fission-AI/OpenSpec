# Spec Delta

## MODIFIED Requirements

### Requirement: Use the create read as the project check

The `/opsx:new` skill and command SHALL choose the change's preset, then run `openspec instructions create --json` with that choice, keeping `--store` when a store is selected, as their project check before `openspec new change`, in place of `openspec list --json`.

#### Scenario: Current CLI

- **WHEN** the create read returns `root`
- **THEN** new reads its `root` and `status` as the project check and makes no separate `openspec list --json` call

#### Scenario: CLI predates instructions create

- **WHEN** the create read, without `--schema`, returns JSON without a `root` field
- **THEN** new runs the project check with `openspec list --json` and continues without lifecycle actions

#### Scenario: User names no preset or schema

- **WHEN** the user doesn't name a preset or schema
- **THEN** new runs the create read and `openspec new change` without preset or schema flags, so the change gets the project's default

#### Scenario: User names a preset

- **WHEN** the user names a preset
- **THEN** new passes it with `--preset` to both the create read and `openspec new change`

#### Scenario: User names a schema

- **WHEN** the user names a schema
- **THEN** new passes it with `--schema` to both the create read and `openspec new change`

#### Scenario: CLI doesn't take a schema on the create read

- **WHEN** the user names a schema, and the create read with `--schema` returns JSON without a `root` field
- **THEN** new runs the create read again without `--schema`, and uses the result
- **AND** still passes `--schema` to `openspec new change`
