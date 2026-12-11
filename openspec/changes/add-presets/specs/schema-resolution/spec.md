# Spec Delta

## MODIFIED Requirements

### Requirement: Use config schema as default for new changes

The system SHALL use the schema field from `openspec/config.yaml` as the default when creating new changes without a preset or an explicit `--schema` flag, and SHALL fall back to the planning-home default when the config supplies no schema. A change created with a preset uses the preset's schema.

#### Scenario: Create change without --schema flag and config exists
- **WHEN** user runs `openspec new change foo` and config contains `schema: "tdd"` and links no presets
- **THEN** system creates change with schema "tdd", even when a planning-home default applies

#### Scenario: Create change without --schema flag and no config
- **WHEN** user runs `openspec new change foo`, no config file exists, and no planning-home default applies
- **THEN** system creates change with default schema "spec-driven"

#### Scenario: Create change with explicit --schema flag
- **WHEN** user runs `openspec new change foo --schema custom` and config contains `schema: "tdd"`
- **THEN** system creates change with schema "custom" (CLI flag overrides config)

#### Scenario: Create change in a project that links presets
- **WHEN** user runs `openspec new change foo`, and config contains `schema: "spec-driven"` and links a preset that uses schema "tdd"
- **THEN** system creates change with the preset, and the change uses the preset's "tdd" schema

### Requirement: Resolve schema with updated precedence order

The system SHALL resolve the schema for a change using the following precedence order: CLI flag, the change's preset, change metadata, project config, planning-home default, hardcoded default.

#### Scenario: CLI flag is provided
- **WHEN** user runs command with `--schema custom`
- **THEN** system uses "custom" regardless of the change's preset, change metadata or config

#### Scenario: Change has a preset
- **WHEN** a change's `.openspec.yaml` names a preset that uses its preset collection's "tdd" schema, and the project has its own "tdd" schema
- **THEN** system uses the "tdd" schema from that preset collection

#### Scenario: Change metadata specifies schema
- **WHEN** change has `.openspec.yaml` with `schema: bound` and no preset, and config has `schema: tdd`
- **THEN** system uses "bound" from change metadata

#### Scenario: Only project config specifies schema
- **WHEN** no CLI flag or change metadata exists, but config has `schema: tdd`
- **THEN** system uses "tdd" from project config, even when a planning-home default applies

#### Scenario: No schema specified anywhere
- **WHEN** no CLI flag, change metadata, project config, or planning-home default
- **THEN** system uses hardcoded default "spec-driven"
