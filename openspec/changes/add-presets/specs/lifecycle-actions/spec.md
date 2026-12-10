# Spec Delta

## ADDED Requirements

### Requirement: Include lifecycle actions from a change's preset

When a change uses a preset, its lifecycle actions SHALL be the preset's followed by the project's own. Each file's triggers refer to actions in the same file.

#### Scenario: Preset and project both add actions

- **WHEN** a change's preset and its project each have an action for `change.apply.completed`
- **THEN** `openspec instructions apply --json` for that change lists the preset's action and then the project's

#### Scenario: Change uses no preset

- **WHEN** a change uses no preset
- **THEN** it gets only the project's actions

#### Scenario: Preset's lifecycle block is invalid

- **WHEN** a change's preset has an invalid `lifecycle:` block
- **THEN** it's reported like an invalid block in the project's config, and the error names the preset's file

### Requirement: Stop when a preset and the project have an action with the same name

When a change's preset and the project each define a lifecycle action with the same name, the system SHALL treat it as an invalid lifecycle config, even if the actions' contents match. The error MUST name the action and both files.

#### Scenario: Starting, applying or archiving a change

- **WHEN** a change's preset and the project both define `verify-tests`
- **THEN** `openspec instructions create|apply|archive --json` for that change returns `lifecycleError`, and the workflow stops and reports it

#### Scenario: Change doesn't use that preset

- **WHEN** the project and a linked preset both define `verify-tests`, and a change doesn't use that preset
- **THEN** the change's actions load normally

#### Scenario: Full-project validation

- **WHEN** `openspec validate --all` runs, and the project and any linked preset each define an action with the same name
- **THEN** the results include a failing `config/lifecycle` item that names the action and both files

### Requirement: Choose a preset before reading Create inputs

Built-in skills and commands that create a change SHALL choose its preset before running `openspec instructions create --json`, and use the same choice for `openspec new change`. They use the project's default preset unless the user names another preset or a schema. This applies to New, Propose, Fast-forward, confirmed Explore capture and Onboard.

#### Scenario: User names no preset

- **WHEN** the user asks for a change without naming a preset or schema
- **THEN** the agent uses the default preset without asking

#### Scenario: User names a preset

- **WHEN** the user says "propose this with lightweight-tdd"
- **THEN** the agent runs both commands with `--preset lightweight-tdd`

#### Scenario: User names a schema

- **WHEN** the user asks for a specific schema
- **THEN** the agent runs both commands with `--schema`

#### Scenario: Preset isn't linked

- **WHEN** the user names a preset the project doesn't link
- **THEN** the agent reports the error and the linked presets, and stops before creating files

### Requirement: List lifecycle actions by preset

`openspec lifecycle actions` SHALL list the project's own actions, followed by each linked preset's actions grouped under the preset's name. With `--at <hook>`, it lists only the actions for that hook, grouped the same way.

#### Scenario: Project and presets have actions

- **WHEN** a user runs `openspec lifecycle actions`, and the project and two linked presets each have actions
- **THEN** the output lists the project's actions, then each preset's under its name, in the order the presets are listed in `config.yaml`

#### Scenario: JSON output

- **WHEN** a user adds `--json`
- **THEN** the project's actions stay in the fields they're in today, and a `presets` list has each preset's name and its actions or error

#### Scenario: Preset has no actions

- **WHEN** a linked preset has no lifecycle actions
- **THEN** it's left out of the list

#### Scenario: Project and a preset have an action with the same name

- **WHEN** the project and a linked preset each define an action with the same name
- **THEN** that preset has an error in place of its actions, which names the action and both files
- **AND** the project's actions and other presets' actions are still listed, and the command exits zero

#### Scenario: Linked preset's lifecycle block is invalid

- **WHEN** a linked preset has an invalid `lifecycle:` block
- **THEN** that preset has an error in place of its actions, and everything else is still listed

## MODIFIED Requirements

### Requirement: Read lifecycle config from the resolved root

The system SHALL read lifecycle config from the resolved OpenSpec root and, for a change that uses a preset, from that preset. When a Store is the resolved root, through `--store <id>` or a repo's `store:` pointer, the Store's config decides, with no merging of repo and Store config. A `lifecycle:` block in a pointer-only repo config SHALL fail instead of being ignored.

#### Scenario: Store selected with --store

- **WHEN** a lifecycle lookup runs with `--store <id>`
- **THEN** actions come from that Store's `openspec/config.yaml`

#### Scenario: Pointer-only repo declares lifecycle

- **WHEN** a repo config contains only `store: <id>` plus a `lifecycle:` block, and that Store is the resolved root
- **THEN** lifecycle lookup fails with an error telling the user to move `lifecycle:` into the Store's config
- **AND** it fails the same way when the `lifecycle:` block contains YAML that cannot be loaded

### Requirement: Deliver lifecycle actions on operation reads

The system SHALL attach an optional `lifecycle` field to `openspec instructions create|apply|archive --json`, grouping matching actions into `before` and `completed` checkpoints with a short `handling` instruction. An invalid `lifecycle:` block yields `lifecycleError` instead, and the rest of the payload is unchanged. `openspec instructions create` returns `root` and the project `context`. With `--change`, `openspec instructions create` SHALL read the schema artifact named `create` instead, so custom schemas that define one keep working. `openspec list` and `openspec status` SHALL stay free of lifecycle actions.

#### Scenario: Checkpoints map to hooks

- **WHEN** an operation read resolves lifecycle actions
- **THEN** `create`, `apply`, and `archive` return `change.<operation>.before` actions as `before` and `change.<operation>.completed` actions as `completed`
- **AND** checkpoints with no actions are omitted
- **AND** `handling` explains `suggest` and `auto` and keeps the listed order
- **AND** for `suggest`, `handling` tells the agent to stop and wait for the user's answer before doing anything else, including later actions and file changes

#### Scenario: No matching triggers

- **WHEN** no trigger targets the operation's hooks
- **THEN** the instruction payload has no `lifecycle` or `lifecycleError` field

#### Scenario: Apply with before and completed actions

- **WHEN** triggers target `change.apply.before` and `change.apply.completed`
- **THEN** `openspec instructions apply --json` includes `lifecycle.before`, `lifecycle.completed`, and `lifecycle.handling`

#### Scenario: Invalid lifecycle config

- **WHEN** the `lifecycle:` block is invalid
- **THEN** `openspec instructions apply --json` exits zero with its normal fields plus `lifecycleError`
- **AND** it has no `lifecycle` field

#### Scenario: Custom schema artifact named create

- **WHEN** a change uses a custom schema with an artifact named `create`, and a user runs `openspec instructions create --change <id> --json`
- **THEN** the output is that artifact's instructions, not the create operation read

#### Scenario: Status and list

- **WHEN** a user runs `openspec status` or `openspec list` with lifecycle config, valid or not
- **THEN** the output has no lifecycle actions or lifecycle errors

#### Scenario: Create without an OpenSpec root

- **WHEN** `openspec instructions create --json` runs where no OpenSpec root resolves
- **THEN** it exits non-zero with `root: null` and a `no_openspec_root` status, like `openspec context --json`
- **AND** it does not resolve an implicit root or create files
