# Spec Delta

## ADDED Requirements

### Requirement: Choose a preset for a new change

`openspec new change` SHALL use the project's default preset, if it links any, and save it in the change in place of a schema. `--preset <name>` picks another linked preset. `--schema <name>` creates the change without a preset.

#### Scenario: Default preset

- **WHEN** a project's first linked preset is `strict-tdd` and the user runs `openspec new change add-login`
- **THEN** the change is created with `strict-tdd`, and uses that preset's schema

#### Scenario: Another preset

- **WHEN** the user runs `openspec new change try-redis-cache --preset lightweight-tdd`
- **THEN** the change is created with `lightweight-tdd`, and uses that preset's schema

#### Scenario: Specific schema

- **WHEN** the user runs `openspec new change update-docs --schema docs`
- **THEN** the change is created with the `docs` schema and no preset

#### Scenario: Preset and schema together

- **WHEN** the user passes both `--preset` and `--schema`
- **THEN** the command stops with an error that says to choose one

#### Scenario: Preset isn't linked

- **WHEN** the user passes `--preset` with a preset the project doesn't link
- **THEN** the command stops with an error that lists the linked presets, and creates nothing

### Requirement: Choose a preset for Create inputs

`openspec instructions create` SHALL return the context and lifecycle actions a new change would get from the project and its default preset. `--preset <name>` uses another linked preset. `--schema <name>`, without `--change`, uses no preset.

#### Scenario: Default preset

- **WHEN** a project's first linked preset sets `context`, and an agent runs `openspec instructions create --json`
- **THEN** the output includes the preset's context followed by the project's
- **AND** `preset` names the preset

#### Scenario: Another preset

- **WHEN** an agent runs `openspec instructions create --preset lightweight-tdd --json`
- **THEN** the output has inputs from `lightweight-tdd` and the project

#### Scenario: Specific schema

- **WHEN** an agent runs `openspec instructions create --schema docs --json`
- **THEN** the output has only the project's inputs, and no `preset` field

### Requirement: Show which preset a change uses

`openspec new change`, `openspec status` and `openspec instructions` SHALL show the preset a change uses, as a `Preset:` line in text output and a `preset` field in JSON. Both are left out for a change without a preset.

#### Scenario: Change uses a preset

- **WHEN** the user runs `openspec status --change add-login` and that change uses `strict-tdd`
- **THEN** the output includes `Preset: strict-tdd`

#### Scenario: JSON output

- **WHEN** an agent runs `openspec status --change add-login --json` and that change uses `strict-tdd`
- **THEN** the JSON includes `"preset": "strict-tdd"`

#### Scenario: Change uses no preset

- **WHEN** the user runs `openspec status` for a change without a preset
- **THEN** the output is the same as before presets existed
