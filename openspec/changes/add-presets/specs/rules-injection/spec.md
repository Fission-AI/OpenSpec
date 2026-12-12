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

The system SHALL check the artifact IDs in a preset's rules against the preset's own schema, and warn about any that don't match.

#### Scenario: Rules for an artifact only the preset's schema has

- **WHEN** a preset's schema has a `test-plan` artifact that no other schema has, and the preset sets rules for it
- **THEN** no warning is shown

#### Scenario: Rules for an unknown artifact

- **WHEN** a preset sets rules for an artifact its schema doesn't have
- **THEN** a warning names the preset and the artifact ID

## MODIFIED Requirements

### Requirement: Validate artifact IDs during instruction loading

The system SHALL validate artifact IDs in the project's rules against every available schema, including those of linked presets, when instructions are loaded and emit warnings for IDs that none of them has.

#### Scenario: All artifact IDs are valid

- **WHEN** instructions loaded and config has `rules: { proposal: [...], specs: [...] }`, and available schemas have those artifacts
- **THEN** no validation warnings are emitted

#### Scenario: Unknown artifact ID in rules

- **WHEN** instructions loaded and config has `rules: { unknownartifact: [...] }`, and `spec-driven` is the only available schema
- **THEN** warning emitted: `Unknown artifact ID in rules: "unknownartifact". It matches no artifact in any available schema. Known artifact IDs: design, proposal, specs, tasks`

#### Scenario: Multiple unknown artifact IDs

- **WHEN** instructions loaded and config has multiple unknown artifact IDs
- **THEN** separate warning emitted for each unknown artifact ID

#### Scenario: Validation warnings shown once per session

- **WHEN** instructions loaded multiple times in same CLI session
- **THEN** each unique validation warning is shown only once (cached)

#### Scenario: Project rules for an artifact only a preset's schema has

- **WHEN** a linked preset's schema has a `test-plan` artifact, and the project's config sets rules for it
- **THEN** no warning is shown
