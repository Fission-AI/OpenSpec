# Spec Delta

## Purpose

Lets a team or community keep its presets, and the schemas they use, together in one place. Defines what a preset collection contains, how the schemas in it are used, and what happens to changes in progress when a project moves it to another commit.

## ADDED Requirements

### Requirement: Define a preset collection

A preset collection SHALL be a git repo or local folder with presets in a `presets` folder. The schemas those presets use, other than built-in ones, are in a `schemas` folder.

#### Scenario: Presets with their own schema

- **WHEN** a git repo or local folder contains `presets/strict-tdd.yaml`, which uses the schema in `schemas/tdd`
- **THEN** a project can link `strict-tdd` from it

#### Scenario: Presets with only built-in schemas

- **WHEN** a preset collection has no `schemas` folder, and its presets use built-in schemas
- **THEN** a project can link its presets

### Requirement: Choose a preset's schema

A preset's `schema` SHALL be the name of a schema in its own preset collection's `schemas` folder, or of a built-in schema. If both have that name, the preset collection's is used. Schemas in the project or the user's machine-wide folder aren't used.

#### Scenario: Schema in the preset collection

- **WHEN** `presets/strict-tdd.yaml` sets `schema: tdd`, and the preset collection has a `schemas/tdd` folder
- **THEN** changes using `strict-tdd` use the schema and templates in that folder

#### Scenario: Built-in schema

- **WHEN** a preset sets `schema: spec-driven`, and its preset collection has no schema with that name
- **THEN** changes using it get the built-in `spec-driven` schema, even in a project that has its own schema with that name

#### Scenario: Preset collection redefines a built-in schema

- **WHEN** a preset sets `schema: spec-driven`, and its preset collection has a `schemas/spec-driven` folder
- **THEN** changes using the preset get that version
- **AND** changes that don't use a preset from that preset collection aren't affected

#### Scenario: OpenSpec adds a built-in schema with the same name

- **WHEN** a preset collection has a `tdd` schema, and a later version of OpenSpec adds a built-in `tdd`
- **THEN** changes using the preset collection's presets keep using its own `tdd`

#### Scenario: Same schema name in several places

- **WHEN** two linked preset collections and the project each have a schema named `tdd`
- **THEN** a change uses the `tdd` from the preset collection its preset is in

#### Scenario: Schema doesn't exist

- **WHEN** a preset sets `schema: docs`, and there's no `docs` schema in its preset collection or built in, even if the project has one
- **THEN** the command stops with an error that names the preset and the schema

#### Scenario: Schema is a path

- **WHEN** a preset sets `schema` to a path, such as `../schemas/tdd`
- **THEN** the command stops with an error that says to use the schema's name

#### Scenario: Schema folder leads outside the preset collection

- **WHEN** a schema folder in a preset collection is a symbolic link to a folder outside it
- **THEN** the command stops with an error that names the schema

### Requirement: Reach a preset collection's schemas only through presets

A project SHALL use a preset collection's schema only through a preset that uses that schema. `config.yaml` and `--schema` can't name it directly.

#### Scenario: Project uses a preset

- **WHEN** a change uses a preset that sets `schema: tdd`, and `tdd` is in that preset's own preset collection
- **THEN** the change uses that `tdd` schema

#### Scenario: Project's config names a preset collection's schema

- **WHEN** `config.yaml` sets `schema: tdd`, and `tdd` exists only in a linked preset collection
- **THEN** OpenSpec treats `tdd` as an unknown schema

#### Scenario: Command names a preset collection's schema

- **WHEN** the user runs `openspec new change add-login --schema tdd`, and `tdd` exists only in a linked preset collection
- **THEN** the command stops with an unknown schema error, and creates nothing

#### Scenario: List of schemas

- **WHEN** the user runs `openspec schemas`
- **THEN** schemas in linked preset collections aren't listed

### Requirement: Move changes in progress with their preset collection

When a project moves a preset collection to another commit, changes in progress that use its presets SHALL use the version at that commit from the next command on.

#### Scenario: Preset collection moves to a newer commit

- **WHEN** a change uses `strict-tdd`, and the project moves its preset collection to a commit where `strict-tdd` has a new rule
- **THEN** the change gets the new rule

#### Scenario: New version adds a required document

- **WHEN** the newer commit's schema adds a document the change doesn't have
- **THEN** the change's status shows that document as not yet written

#### Scenario: New version adds specs

- **WHEN** a change was created when its preset's schema had no specs, and the newer commit's schema adds them
- **THEN** the change's status shows specs as skipped
- **AND** once `skip_specs` is removed from the change's `.openspec.yaml`, its status shows specs as not yet written
