# Spec Delta

## MODIFIED Requirements

### Requirement: Load create inputs from the CLI

The `/opsx:propose` skill and command SHALL choose the change's preset, then run `openspec instructions create --json` with that choice, keeping `--store` when a store is selected, before creating the change. They SHALL use the returned `root.path` and `context`, and SHALL NOT read `openspec/config.yaml` by hand.

#### Scenario: Current CLI

- **WHEN** the create read returns `root`
- **THEN** propose uses `root.path` as the OpenSpec root and applies `context` before exploring the codebase or making planning decisions

#### Scenario: No OpenSpec root

- **WHEN** the create read reports `no_openspec_root`
- **THEN** propose stops without creating or changing any files and follows the project check

#### Scenario: CLI predates instructions create

- **WHEN** the create read, without `--schema`, returns JSON without a `root` field
- **THEN** propose runs `openspec context --json` for the root checks
- **AND** continues without early project context or lifecycle actions

#### Scenario: User names no preset or schema

- **WHEN** the user doesn't name a preset or schema
- **THEN** propose runs the create read and `openspec new change` without preset or schema flags, so the change gets the project's default

#### Scenario: User names a preset

- **WHEN** the user names a preset
- **THEN** propose passes it with `--preset` to both the create read and `openspec new change`

#### Scenario: User names a schema

- **WHEN** the user names a schema
- **THEN** propose passes it with `--schema` to both the create read and `openspec new change`

#### Scenario: CLI doesn't take a schema on the create read

- **WHEN** the user names a schema, and the create read with `--schema` returns JSON without a `root` field
- **THEN** propose runs the create read again without `--schema`, and uses the result
- **AND** still passes `--schema` to `openspec new change`
