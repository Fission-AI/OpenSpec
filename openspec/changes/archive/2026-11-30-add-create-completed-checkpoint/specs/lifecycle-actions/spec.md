## MODIFIED Requirements

### Requirement: Configure lifecycle actions and triggers

The system SHALL let a project declare named lifecycle actions under `lifecycle.actions` in `openspec/config.yaml`, and triggers under `lifecycle.triggers` that attach an action to a hook with a mode. An action has required `instructions` and optional `title` and `description`. A trigger has required `on`, `action`, and `mode`, where mode is `suggest` or `auto`.

#### Scenario: Project configures actions and triggers

- **WHEN** config declares actions under `lifecycle.actions` and triggers under `lifecycle.triggers`
- **THEN** each trigger's action is available at its hook with its mode
- **AND** actions at one hook keep the order of their triggers

#### Scenario: Hook names

- **WHEN** a trigger sets `on`
- **THEN** it accepts the built-in hooks `change.create.before`, `change.create.completed`, `change.apply.before`, `change.apply.completed`, `change.archive.before`, and `change.archive.completed`
- **AND** it accepts custom hooks named `custom.` followed by dot-separated kebab-case segments, such as `custom.security-review.completed`

#### Scenario: Project has no lifecycle block

- **WHEN** config has no `lifecycle:` key
- **THEN** every command behaves as it did before lifecycle actions existed

#### Scenario: Action has no title

- **WHEN** an action sets no `title`
- **THEN** callers receive the action id as its title

### Requirement: Deliver lifecycle actions on operation reads

The system SHALL attach an optional `lifecycle` field to `openspec instructions create|apply|archive --json`, grouping matching actions into `before` and `completed` checkpoints with a short `handling` instruction. An invalid `lifecycle:` block yields `lifecycleError` instead, and the rest of the payload is unchanged. `openspec instructions create` returns `root` and the project `context`. With `--change` or `--schema`, `openspec instructions create` SHALL read the schema artifact named `create` instead, so custom schemas that define one keep working. `openspec list` and `openspec status` SHALL stay free of lifecycle actions.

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

## ADDED Requirements

### Requirement: Handle Create actions in every creating workflow

Built-in skills and commands that create a new change SHALL handle the Create checkpoints from the same root-scoped operation read. This applies to New, Propose, Fast-forward, confirmed Explore capture and Onboard.

#### Scenario: Create a new change

- **WHEN** the agent is about to create a new change
- **THEN** it handles configured `change.create.before` actions before running `openspec new change`
- **AND** only after successful creation it handles `change.create.completed` once, before writing any planning artifact

#### Scenario: Continue or revisit

- **WHEN** the user continues planning or revisits an existing change
- **THEN** the agent skips both Create checkpoints

#### Scenario: Explore or Onboard without creating

- **WHEN** the user is exploring without confirming a new change, or only asks Onboard for a workflow reference
- **THEN** the agent does not offer or run Create actions

#### Scenario: Confirm an Explore capture

- **WHEN** the user requests a new change or accepts an offer to create it in Explore
- **THEN** Explore handles Create actions in their configured modes using normal tool permissions
- **AND** outside those actions it writes only the confirmed change artifacts
- **AND** Explore never implements code, including through a Create action

#### Scenario: Invalid configuration

- **WHEN** the Create read returns `lifecycleError`
- **THEN** the agent reports the issues and fix and stops before creating files

#### Scenario: Failed scaffold

- **WHEN** the scaffold command fails, including when another caller created the same change first
- **THEN** the agent skips completion actions
