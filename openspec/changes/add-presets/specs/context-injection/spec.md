# Spec Delta

## ADDED Requirements

### Requirement: Include context from a change's preset

When a change uses a preset, its context SHALL be the preset's followed by the project's own, separated by a blank line. This applies to instructions for every artifact, and to create, apply and archive inputs.

#### Scenario: Preset and project both set context

- **WHEN** a change's preset sets `context: "Every feature needs a feature flag"` and the project sets `context: "Tech stack: TypeScript"`
- **THEN** the change's instructions include both, with the preset's first

#### Scenario: Only the preset sets context

- **WHEN** a change's preset sets `context` and the project doesn't
- **THEN** the change's instructions include the preset's context

#### Scenario: Change uses no preset

- **WHEN** a change uses no preset
- **THEN** its instructions include only the project's context

#### Scenario: Preset's context is too large

- **WHEN** a preset's `context` is over the 50KB limit for project context
- **THEN** it's left out with a warning that names the preset, and the project's context is still included
