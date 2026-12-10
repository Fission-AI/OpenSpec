# Spec Delta

## ADDED Requirements

### Requirement: Include rules from a change's preset

When a change uses a preset, its rules for each artifact SHALL be the preset's followed by the project's own.

#### Scenario: Preset and project both set rules

- **WHEN** a change's preset sets a rule for `tasks` and the project sets another rule for `tasks`
- **THEN** the change's `tasks` instructions include both, with the preset's first

#### Scenario: Only the preset sets rules

- **WHEN** a change's preset sets rules for `proposal` and the project sets none
- **THEN** the change's `proposal` instructions include the preset's rules

#### Scenario: Change uses no preset

- **WHEN** a change uses no preset
- **THEN** its instructions include only the project's rules

### Requirement: Check artifact IDs in rules when presets are linked

The system SHALL check the artifact IDs in a preset's rules against the preset's own schema, and warn about any that don't match. Rules in the project's config SHALL also accept artifact IDs from the schemas of linked presets.

#### Scenario: Rules for an artifact only the preset's schema has

- **WHEN** a preset's schema has a `test-plan` artifact that no other schema has, and the preset sets rules for it
- **THEN** no warning is shown

#### Scenario: Rules for an unknown artifact

- **WHEN** a preset sets rules for an artifact its schema doesn't have
- **THEN** a warning names the preset and the artifact ID

#### Scenario: Project rules for an artifact only a preset's schema has

- **WHEN** a linked preset's schema has a `test-plan` artifact, and the project's config sets rules for it
- **THEN** no warning is shown
