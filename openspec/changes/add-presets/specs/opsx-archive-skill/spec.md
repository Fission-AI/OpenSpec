# Spec Delta

## MODIFIED Requirements

### Requirement: Load current archive operation inputs

The `/opsx:archive` skill SHALL request current archive operation inputs after resolving the target change and selected planning root, while preserving its existing archive workflow. It SHALL stop if the change's preset can't be loaded.

#### Scenario: Archive context and guidance are configured

- **WHEN** the skill has selected a change
- **AND** current config contains project context and `operations.archive.guidance`
- **THEN** the skill calls `openspec instructions archive --change "<name>" --json` with the selected-root context
- **AND** treats context as a required prompt-level instruction input
- **AND** tells the agent to read it and apply relevant project facts, conventions, and constraints
- **AND** treats operation guidance as optional additive advice
- **AND** tells the agent to read and consider it and follow entries that are applicable and compatible with the built-in archive workflow

#### Scenario: Archive operation inputs are absent

- **WHEN** archive instruction output omits context and operation guidance
- **THEN** the skill continues with its existing archive workflow

#### Scenario: Change's preset can't be loaded

- **WHEN** the lookup fails with a preset error, such as a preset that isn't linked
- **THEN** the skill reports the error and stops before syncing specs or moving the change

#### Scenario: Archive instruction lookup fails

- **WHEN** `openspec instructions archive --change "<name>" --json` exits non-zero or does not return valid archive-instruction JSON, for any reason other than a preset error
- **THEN** the skill treats the lookup as optional and continues the archive with no context and no operation guidance
- **AND** does not report an error or stop, so an older CLI that lacks the command still archives normally

#### Scenario: Archive context or guidance conflicts with the workflow

- **WHEN** returned context or operation guidance conflicts with a built-in archive step, explicit user choice, resolved path, or command contract
- **THEN** the generated skill keeps required project context and advisory operation guidance separate from built-in steps and CLI-derived values
- **AND** tells the agent to report context conflicts
- **AND** tells the agent to explain why conflicting or inapplicable operation guidance was not followed
- **AND** this change leaves existing CLI checks, resolved paths, and command contracts unchanged
- **AND** the template tells the agent not to infer replacement paths, skipped prompts, or command flags from either field
- **AND** the system does not represent that prompt-level precedence as an enforceable check

#### Scenario: Archive consumes runtime instructions without copying them

- **WHEN** the skill receives context or operation guidance
- **THEN** it does not copy those fields verbatim into specs, change artifacts, or archive summaries unless separately requested by the user

### Requirement: Handle Archive lifecycle checkpoints

The `/opsx:archive` skill and command SHALL act on optional `lifecycle` and `lifecycleError` fields of their existing `openspec instructions archive --json` read. They SHALL NOT call `openspec lifecycle actions`. A failed lookup SHALL never block archiving, unless it fails with a preset error.

#### Scenario: Before actions configured

- **WHEN** the archive read includes `lifecycle.before`
- **THEN** the skill handles those actions once, following `lifecycle.handling`, after the user chooses to proceed and the required preflight checks pass, before syncing specs or moving the change
- **AND** a change with no delta specs reaches the same actions without a sync prompt
- **AND** after a sync prompt, the skill resumes with the archive inputs it already read

#### Scenario: Completed actions configured

- **WHEN** the archive read includes `lifecycle.completed`
- **AND** the change folder has moved to the archive
- **THEN** the skill handles those actions once, following `lifecycle.handling`
- **AND** does so whether specs were synced, sync was skipped, or the change had no delta specs

#### Scenario: Invalid lifecycle config

- **WHEN** the archive read includes `lifecycleError`
- **THEN** the skill reports its `issues` and `fix` and stops before syncing specs or moving the change

#### Scenario: Older CLI or failed lookup

- **WHEN** the archive read omits both fields, exits non-zero, or returns invalid JSON, for any reason other than a preset error
- **THEN** the skill archives as before with no lifecycle actions

#### Scenario: Cancel or fail preflight

- **WHEN** the user cancels at the sync choice, the target is already occupied, or a required specs-rule lookup fails before a selected sync
- **THEN** the skill skips both Archive checkpoints
