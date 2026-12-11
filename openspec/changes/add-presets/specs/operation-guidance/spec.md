# Spec Delta

## ADDED Requirements

### Requirement: Include guidance from a change's preset

When a change uses a preset, its guidance for each operation SHALL be the preset's followed by the project's own.

#### Scenario: Preset and project both set guidance

- **WHEN** a change's preset and its project both set `operations.apply.guidance`
- **THEN** the change's apply instructions include both, with the preset's first

#### Scenario: Only the preset sets guidance

- **WHEN** a change's preset sets `operations.archive.guidance` and the project doesn't
- **THEN** the change's archive inputs include the preset's guidance

#### Scenario: Change uses no preset

- **WHEN** a change uses no preset
- **THEN** it gets only the project's guidance
