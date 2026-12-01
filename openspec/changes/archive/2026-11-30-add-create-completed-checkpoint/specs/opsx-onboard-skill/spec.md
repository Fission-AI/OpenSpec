## MODIFIED Requirements

### Requirement: Guided Implementation

The skill SHALL guide implementation through the installed Apply workflow, with narration connecting tasks back to artifacts.

#### Scenario: Implementation with narration

- **WHEN** implementing tasks
- **THEN** agent announces each task before working on it
- **AND** implements the change in the codebase
- **AND** occasionally references how specs/design informed decisions
- **AND** marks each task complete as it finishes
- **AND** keeps narration light (not over-explaining)

#### Scenario: Implementation completion

- **WHEN** all tasks are complete
- **THEN** agent announces completion
- **AND** summarizes what was done
- **AND** transitions to archive phase

#### Scenario: Apply pauses or is unavailable

- **WHEN** Apply is blocked, pauses, or is unavailable
- **THEN** the tutorial pauses at implementation and explains how to continue
- **AND** it does not move on to Archive
