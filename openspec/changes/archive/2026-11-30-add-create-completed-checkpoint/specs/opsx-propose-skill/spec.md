## MODIFIED Requirements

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
