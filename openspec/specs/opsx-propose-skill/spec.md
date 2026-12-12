# opsx-propose-skill Specification

## Purpose

Defines how the `/opsx:propose` skill and command load create inputs from the CLI and handle the `change.create.before` lifecycle checkpoint.

## Requirements

### Requirement: Load create inputs from the CLI

The `/opsx:propose` skill and command SHALL run `openspec instructions create --json`, keeping `--store` when a store is selected, before choosing a schema or creating the change. They SHALL use the returned `root.path` and `context`, and SHALL NOT read `openspec/config.yaml` by hand.

#### Scenario: Current CLI

- **WHEN** the create read returns `root`
- **THEN** propose uses `root.path` as the OpenSpec root and applies `context` before exploring the codebase or making planning decisions

#### Scenario: No OpenSpec root

- **WHEN** the create read reports `no_openspec_root`
- **THEN** propose stops without creating or changing any files and follows the project check

#### Scenario: CLI predates instructions create

- **WHEN** the create read returns JSON without a `root` field
- **THEN** propose runs `openspec context --json` for the root checks
- **AND** continues without early project context or lifecycle actions

### Requirement: Handle the create checkpoint in propose

The propose skill and command SHALL handle configured actions from the initial Create read at their respective checkpoints, without a separate lifecycle lookup.

#### Scenario: Before actions configured

- **WHEN** the create read includes `lifecycle.before`
- **THEN** propose handles those actions once, following `lifecycle.handling`, before creating the change

#### Scenario: Invalid lifecycle config

- **WHEN** the create read includes `lifecycleError`
- **THEN** propose reports its `issues` and `fix` and stops without creating or editing any files

#### Scenario: No lifecycle fields

- **WHEN** the create read has neither `lifecycle` nor `lifecycleError`
- **THEN** propose creates the change as before

#### Scenario: A new change was created

- **WHEN** `openspec new change` succeeds and the initial read includes `lifecycle.completed`
- **THEN** propose handles those actions once for the new change, following `lifecycle.handling`, before drafting any planning artifact
- **AND** a suggested action waits for acceptance or skipping before the workflow continues

#### Scenario: Creation fails or the user resumes an existing change

- **WHEN** propose fails to create the change or continues work on an existing change
- **THEN** it skips the completion checkpoint

#### Scenario: A completion action is interrupted

- **WHEN** a completion action only partly succeeds
- **THEN** the agent keeps the scaffold, reports the known outcome when possible, and leaves any retry to the user
