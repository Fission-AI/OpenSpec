# Spec Delta

## Purpose

Lets teams and communities share how they work with OpenSpec across projects. Defines how a preset is written, linked from a project, chosen for a change, and combined with the project's own settings.

## ADDED Requirements

### Requirement: Define a preset

A preset SHALL be a file named `presets/<name>.yaml` in a preset collection, written in the same format as a project's `config.yaml`. It MUST set `schema`, and can also set `context`, `rules`, `operations` and `lifecycle`. An invalid `context`, `rules` or `operations` value is an error, unlike in `config.yaml`. The preset's name is its file name without `.yaml`, and MUST be kebab-case.

#### Scenario: Preset with a schema and rules

- **WHEN** a preset collection contains `presets/strict-tdd.yaml`, which sets `schema` and `rules`
- **THEN** a project can link it as `strict-tdd`

#### Scenario: Preset with only a schema

- **WHEN** a preset sets `schema` and nothing else
- **THEN** a project can link it to share just that schema

#### Scenario: Preset without a schema

- **WHEN** a project links a preset that doesn't set `schema`
- **THEN** the command stops with an error that names the preset and says it must set `schema`

#### Scenario: Preset sets any other field

- **WHEN** a project links a preset that sets another field, such as a misspelled `rule`, or `store`, `references`, `githubCopilot`, `skillsScope` or `presets`
- **THEN** the command stops with an error that names the preset and the field

#### Scenario: Preset has an invalid value

- **WHEN** a project links a preset with an invalid `context`, `rules` or `operations` value, such as `rules: { tasks: "Run the tests" }`, where the rules should be a list
- **THEN** the command stops with an error that names the preset and the field

### Requirement: Link presets from a project

A project SHALL link presets through a `presets` list in `config.yaml`. Each entry is one preset collection: either a `repo` URL with the full `sha` of a commit, or the `path` of a local folder, which is absolute or relative to the folder that holds `config.yaml`. Its `use` list names the presets to link.

#### Scenario: Link from a git repo

- **WHEN** an entry sets `repo`, `sha` and `use: [strict-tdd, lightweight-tdd]`
- **THEN** the project can use both presets, as they were at that commit

#### Scenario: Link from a local folder

- **WHEN** an entry sets `path` and `use: [experimental]`
- **THEN** the project can use that preset directly from the folder
- **AND** edits to the folder take effect on the next command

#### Scenario: Local folder on Windows

- **WHEN** an entry sets `path: C:\Users\you\presets`
- **THEN** the project uses the presets in that folder

#### Scenario: Relative path

- **WHEN** `openspec/config.yaml` has an entry that sets `path: ../../presets`
- **THEN** the project uses the presets in the `presets` folder beside the project's folder, whichever folder the command runs in

#### Scenario: Relative path with backslashes

- **WHEN** an entry sets `path: ..\..\presets`
- **THEN** every platform reads it as `../../presets`

#### Scenario: Path that isn't relative to config.yaml

- **WHEN** an entry's `path` starts with `~`, or is a Windows path with a drive but no root, such as `C:presets`
- **THEN** the command stops with an error that names the path

#### Scenario: Entry is incomplete or contradictory

- **WHEN** an entry sets `repo` without a full commit `sha`, sets both `repo` and `path`, or has no presets in `use`
- **THEN** the command stops with an error that names the entry and what to fix

#### Scenario: Preset isn't in the preset collection

- **WHEN** `use` names a preset the preset collection doesn't have
- **THEN** the command stops with an error that names the preset and the preset collection

#### Scenario: Capital letters don't match

- **WHEN** `use` lists `strict-tdd`, and the preset collection's file is named `presets/Strict-TDD.yaml`
- **THEN** the command stops with the same error as for a missing preset, on macOS, Linux and Windows

#### Scenario: Two presets with the same name

- **WHEN** a project links a preset named `strict-tdd` from each of two preset collections
- **THEN** the command stops with an error that names the preset and both preset collections

#### Scenario: Project links no presets

- **WHEN** `config.yaml` has no `presets` list
- **THEN** every command uses only the project's own settings

### Requirement: Read presets from the selected OpenSpec root

The system SHALL read the `presets` list from the OpenSpec root a command is using. When that root is a store, the store's `config.yaml` decides which presets are linked.

#### Scenario: Store is selected

- **WHEN** a command runs with `--store <id>`
- **THEN** it uses the presets linked in that store's `config.yaml`

#### Scenario: Repo that only points to a store

- **WHEN** a repo's `config.yaml` points to a store and also has a `presets` list
- **THEN** the command stops with an error that says to move `presets` to the store's `config.yaml`

### Requirement: Use one preset per change

Each change SHALL use at most one preset. The preset is chosen when the change is created and saved by name in the change's `.openspec.yaml`, in place of a schema. A new change uses the first preset listed in `config.yaml`, unless the user chooses otherwise.

#### Scenario: Default preset

- **WHEN** a project links `strict-tdd` and then `lightweight-tdd`, and the user creates a change without choosing a preset
- **THEN** the change uses `strict-tdd`

#### Scenario: What a change saves

- **WHEN** a change is created with `strict-tdd`
- **THEN** its `.openspec.yaml` has `preset: strict-tdd` and no `schema`

#### Scenario: Project also sets a schema

- **WHEN** `config.yaml` sets `schema: spec-driven` and links `strict-tdd`, and the user creates a change without choosing a preset
- **THEN** the change uses `strict-tdd` and its schema

#### Scenario: Another preset is chosen

- **WHEN** the user creates a change and chooses `lightweight-tdd`
- **THEN** the change uses `lightweight-tdd`

#### Scenario: Preset is linked while a change is in progress

- **WHEN** a project links a preset after a change was created
- **THEN** that change keeps its schema and settings

#### Scenario: A change's preset is no longer linked

- **WHEN** a command works on a change whose saved preset isn't linked
- **THEN** it stops with an error that names the preset and says to link it again
- **AND** `openspec list` still lists the change

### Requirement: Combine a preset with the project's settings

A change SHALL use a preset's settings only if it uses that preset. It then gets the preset's schema, and its context, rules, operation guidance and lifecycle actions are the preset's followed by the project's own.

#### Scenario: Preset and project both set rules

- **WHEN** a change's preset and its project both set rules for `tasks`
- **THEN** the change's `tasks` rules are the preset's followed by the project's

#### Scenario: Changes use different presets

- **WHEN** one change uses `strict-tdd` and another uses `lightweight-tdd`
- **THEN** each change gets settings from its own preset and the project, and none from the other preset

#### Scenario: Change without a preset

- **WHEN** a change has no saved preset
- **THEN** it gets only its own schema and the project's settings

### Requirement: Identify preset errors in JSON

When a command run with `--json` stops because of a preset or preset collection, the error SHALL have a `code` that starts with `preset_`, so skills can tell it from other errors.

#### Scenario: A change's preset isn't linked

- **WHEN** an agent runs `openspec instructions archive --change add-login --json`, and that change's preset isn't linked
- **THEN** the command exits non-zero, and its JSON has an error with a `code` that starts with `preset_`

### Requirement: Use presets when exploring

Explore SHALL follow the same context and rules as the change being explored: its preset's, if it has one, and the project's own. When there's no change yet, Explore follows the context a new change would get. Rules don't apply until there's a change to write.

#### Scenario: Exploring a change that uses a preset

- **WHEN** the user explores a change that uses `strict-tdd`, and that preset has a rule for `tasks`
- **THEN** Explore follows that rule when it edits the change's tasks

#### Scenario: Exploring a change without a preset

- **WHEN** the user explores a change that uses no preset
- **THEN** Explore follows only the project's own context and rules

#### Scenario: No change yet

- **WHEN** the user explores an idea before creating a change, and the project's default preset sets `context`
- **THEN** Explore uses the preset's context as well as the project's
