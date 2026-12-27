# Spec Delta

## MODIFIED Requirements

### Requirement: Completeness Verification
The agent SHALL verify that all required work has been completed.

#### Scenario: Task completion check
- **WHEN** verifying completeness
- **THEN** the agent reads the task descriptions and their state from the files listed in `trackingFiles` of the apply instructions
- **AND** `trackingFiles` covers every concrete file matched by the active schema's `apply.tracks`, regardless of the tracked artifact's ID
- **AND** reports complete and total task counts from `progress`
- **AND** reports completion status with specific incomplete tasks listed
- **AND** reports unticked checkboxes that have no description

#### Scenario: Tracking evidence becomes unavailable
- **WHEN** one or more files matched by `apply.tracks` cannot be read after resolution
- **THEN** apply instructions include every unavailable path and reason
- **AND** preserve progress from readable tracking files
- **AND** do not report `all_done`
- **AND** the agent marks Task Completion as not verified from partial evidence

#### Scenario: Spec coverage check
- **WHEN** verifying completeness
- **AND** delta specs exist in `openspec/changes/<name>/specs/`
- **THEN** the agent extracts all requirements from delta specs, noting the delta section each one sits under
- **AND** searches codebase for implementation of each ADDED or MODIFIED requirement
- **AND** reports which ADDED or MODIFIED requirements appear to have implementation vs which are missing
- **AND** checks REMOVED and RENAMED requirements as described in the Removed requirement and Renamed requirement scenarios

#### Scenario: All tasks complete
- **WHEN** all tasks are marked complete
- **THEN** report "Tasks: N/N complete"
- **AND** mark Task Completion as passed only when task descriptions are available
- **AND** mark the completeness dimension as passed only when all applicable checks ran and passed

#### Scenario: Incomplete tasks found
- **WHEN** some tasks are incomplete
- **THEN** report "Tasks: X/N complete"
- **AND** list each incomplete task
- **AND** mark as CRITICAL issue
- **AND** suggest: "Complete remaining tasks or mark as done if already implemented"
