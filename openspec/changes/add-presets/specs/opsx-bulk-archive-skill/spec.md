# Spec Delta

## MODIFIED Requirements

### Requirement: Load current archive inputs for a batch

The `/opsx:bulk-archive` skill SHALL request current archive operation inputs for each selected change before it changes any files, and SHALL use each change's inputs only for that change. It SHALL leave out of the batch any change whose preset isn't linked, and otherwise keep its existing batch orchestration.

#### Scenario: Batch context and guidance are configured

- **WHEN** the skill has selected one or more changes from one planning root
- **THEN** it calls `openspec instructions archive --change "<selected-change>" --json` once for each selected change
- **AND** treats context as a required prompt-level instruction input and applies relevant project facts, conventions, and constraints to that change
- **AND** treats operation guidance as optional additive advice, considers every entry, and follows entries that are applicable and compatible with the built-in batch workflow

#### Scenario: Changes use different presets

- **WHEN** a batch contains changes that use different presets
- **THEN** each change is archived with inputs from its own preset and the project, and none from another change's preset

#### Scenario: Batch operation inputs are absent

- **WHEN** archive instruction output omits context and operation guidance
- **THEN** the skill continues with its existing bulk archive behavior

#### Scenario: A change's preset isn't linked

- **WHEN** a batch has a change whose preset isn't linked, along with changes that use linked presets or none, so only the first change's archive instruction lookup fails with a preset error
- **THEN** the skill treats that change as not selected, reports the error, and continues with the other changes

#### Scenario: A linked preset can't be used

- **WHEN** a linked preset collection isn't available, or a linked preset isn't valid, so `openspec list --json` reports an error
- **THEN** the skill reports the error and archives nothing, even changes that use another preset or none

#### Scenario: Batch archive instruction lookup fails

- **WHEN** `openspec instructions archive --change "<selected-change>" --json` exits non-zero or does not return valid archive-instruction JSON, for any reason other than a preset error
- **THEN** the skill treats the lookup as optional and continues the batch with no context and no operation guidance for that change
- **AND** does not report an error or stop the batch, so an older CLI that lacks the command still archives normally

#### Scenario: Context or guidance conflicts with batch behavior

- **WHEN** context or operation guidance conflicts with built-in conflict analysis, explicit user choices, resolved paths, or command contracts
- **THEN** the generated skill keeps required project context and advisory operation guidance separate from conflict analysis and CLI-derived values
- **AND** tells the agent to report context conflicts
- **AND** tells the agent to explain why conflicting or inapplicable operation guidance was not followed
- **AND** this change leaves existing CLI checks, resolved paths, and command contracts unchanged
- **AND** the template tells the agent not to infer skipped prompts, replacement paths, or command flags from either field
- **AND** the system does not represent that prompt-level precedence as an enforceable check

### Requirement: Handle Archive lifecycle checkpoints per change

The `/opsx:bulk-archive` skill and command SHALL act on optional `lifecycle` and `lifecycleError` fields of each selected change's `openspec instructions archive --json` read, applying a change's actions only to that change. They SHALL NOT call `openspec lifecycle actions`. A failed lookup or a `lifecycleError` for one change SHALL NOT block the others.

#### Scenario: Before actions configured

- **WHEN** a change's archive read includes `lifecycle.before`
- **THEN** the skill handles those actions once for that change, before syncing its specs or moving it

#### Scenario: Completed actions configured

- **WHEN** a change's archive read includes `lifecycle.completed`
- **AND** its change folder has moved to the archive
- **THEN** the skill handles those actions once for that change, whether or not its specs were synced

#### Scenario: Invalid lifecycle config

- **WHEN** a change's archive read includes `lifecycleError`
- **THEN** the skill reports its `issues` and `fix`, and treats that change as not selected before any main-spec write or change move
- **AND** it continues with the other changes

#### Scenario: Every change has the same invalid lifecycle config

- **WHEN** the project's own `lifecycle:` block is invalid, so every change's archive read includes `lifecycleError`
- **THEN** the skill reports the `issues` and `fix` once and archives nothing
