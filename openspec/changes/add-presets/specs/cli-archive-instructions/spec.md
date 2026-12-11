# Spec Delta

## ADDED Requirements

### Requirement: Include archive inputs from the change's preset

When the change passed to `openspec instructions archive --change <name>` uses a preset, the output SHALL include that preset's context, archive guidance and archive lifecycle actions along with the project's own.

#### Scenario: Change uses a preset

- **WHEN** a user runs `openspec instructions archive --change add-login --json`, and `add-login` uses a preset with archive guidance
- **THEN** the output includes the preset's guidance followed by the project's

#### Scenario: Changes use different presets

- **WHEN** a user runs the command for two changes that use different presets
- **THEN** each output has inputs from that change's preset and the project, and none from the other preset

#### Scenario: Change uses no preset

- **WHEN** the change uses no preset
- **THEN** the output includes only the project's inputs
