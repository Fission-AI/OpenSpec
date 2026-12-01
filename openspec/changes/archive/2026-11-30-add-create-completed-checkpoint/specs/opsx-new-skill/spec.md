## MODIFIED Requirements

### Requirement: Handle the create checkpoint in new

The new skill and command SHALL handle configured actions from the initial Create read at their respective checkpoints, without a separate lifecycle lookup.

#### Scenario: Before actions configured

- **WHEN** the create read includes `lifecycle.before`
- **THEN** new handles those actions once, following `lifecycle.handling`, before creating the change

#### Scenario: Invalid lifecycle config

- **WHEN** the create read includes `lifecycleError`
- **THEN** new reports its `issues` and `fix` and stops without creating any files

#### Scenario: No lifecycle fields

- **WHEN** the create read has neither `lifecycle` nor `lifecycleError`
- **THEN** new creates the change as before

#### Scenario: A new change was created

- **WHEN** `openspec new change` succeeds and the initial read includes `lifecycle.completed`
- **THEN** new handles those actions once for the new change, following `lifecycle.handling`, before showing the first artifact template
- **AND** a suggested action waits for acceptance or skipping before the workflow continues

#### Scenario: Creation fails or the user resumes an existing change

- **WHEN** new fails to create the change or continues work on an existing change
- **THEN** it skips the completion checkpoint

#### Scenario: A completion action is interrupted

- **WHEN** a completion action only partly succeeds
- **THEN** the agent keeps the scaffold, reports the known outcome when possible, and leaves any retry to the user
