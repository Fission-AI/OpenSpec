# Spec Delta

## Purpose
Defines how a project declares lifecycle actions in its OpenSpec config and how that declaration is validated, so agents get reliable, project-specific instructions at named points in a change's life.

## ADDED Requirements

### Requirement: Declare lifecycle actions and triggers

The system SHALL let a project declare an optional top-level `lifecycle:` block in `openspec/config.yaml` containing `actions` (a map from kebab-case action id to `{ instructions, title?, description? }`) and `triggers` (an array of `{ on, action, mode }`). `mode` is required and is either `suggest` or `auto`. An action without a `title` is presented with its id as the title. Triggers for a hook keep their declared order.

#### Scenario: Valid configuration
- **WHEN** config declares action `run-lint` with instructions and a trigger `{ on: change.apply.completed, action: run-lint, mode: auto }`
- **THEN** the lifecycle configuration loads with that action attached to `change.apply.completed` in `auto` mode

#### Scenario: Title defaults to id
- **WHEN** an action omits `title`
- **THEN** its title is its action id

#### Scenario: Trigger order preserved
- **WHEN** three triggers target the same hook
- **THEN** the actions for that hook are reported in the order the triggers were declared

#### Scenario: No lifecycle block
- **WHEN** config has no `lifecycle:` key
- **THEN** no lifecycle behavior, output field, or validation item is produced

### Requirement: Supported hooks

The system SHALL accept the built-in hooks `change.create.before`, `change.apply.before`, `change.apply.completed`, `change.archive.before`, and `change.archive.completed`, and custom hooks of the form `custom.<segment>` where each dot-separated segment after `custom.` is kebab-case. Any other hook name is invalid.

#### Scenario: Custom hook accepted
- **WHEN** a trigger uses `on: custom.release.notes`
- **THEN** the trigger is valid

#### Scenario: Unknown hook rejected
- **WHEN** a trigger uses `on: change.apply.after` or `custom.Release`
- **THEN** validation fails and names the offending `lifecycle.triggers[n].on` path and the accepted hooks

### Requirement: Strict lifecycle validation

The system SHALL reject a malformed `lifecycle:` block with an error naming the config path of each problem. It SHALL reject: unknown keys at any level; a `policy` key, stating that policy is not supported yet; duplicate action ids, including duplicate YAML keys; more than one `lifecycle:` block; duplicate `(on, action)` trigger pairs; triggers referencing undefined actions; invalid `mode`; invalid hook names; invalid action ids; and empty or whitespace-only `instructions`.

#### Scenario: Unknown key
- **WHEN** an action contains an extra key `command`
- **THEN** validation fails naming `lifecycle.actions.<id>.command` as unknown

#### Scenario: Policy not supported
- **WHEN** `lifecycle.policy` is present
- **THEN** validation fails stating that `policy` is not supported yet

#### Scenario: Duplicate action id via YAML keys
- **WHEN** the same action id appears twice under `actions`
- **THEN** validation fails naming the duplicate id

#### Scenario: Repeated lifecycle block
- **WHEN** `lifecycle:` appears twice at the top level
- **THEN** validation fails instead of using either block

#### Scenario: Duplicate trigger pair
- **WHEN** two triggers share the same `on` and `action`
- **THEN** validation fails naming both trigger indexes

#### Scenario: Missing action reference
- **WHEN** a trigger references an action that is not defined
- **THEN** validation fails naming `lifecycle.triggers[n].action` and the missing id

#### Scenario: Missing or invalid mode
- **WHEN** a trigger omits `mode` or uses a value other than `suggest` or `auto`
- **THEN** validation fails naming `lifecycle.triggers[n].mode`

#### Scenario: Empty instructions
- **WHEN** an action's `instructions` is empty or whitespace
- **THEN** validation fails naming `lifecycle.actions.<id>.instructions`

### Requirement: Lifecycle problems stay isolated

The system SHALL keep commands that do not consume lifecycle configuration working when `lifecycle:` is malformed, including `list`, `status`, `archive`, and `validate --specs` / `--changes`. Existing project config fields continue to load as before.

#### Scenario: Unrelated command with malformed lifecycle
- **WHEN** `lifecycle:` is invalid and the user runs `openspec list`
- **THEN** the command succeeds with its normal output and no lifecycle error

### Requirement: Lifecycle config comes from the resolved root

The system SHALL read lifecycle configuration only from the resolved OpenSpec root's config, without merging a repository config with a store config. When a repository's pointer-only config (`store: <id>`) also declares `lifecycle:`, lifecycle validation SHALL fail and tell the user to move `lifecycle:` into the store's config. Path handling SHALL work with Windows and POSIX separators.

#### Scenario: Store root
- **WHEN** the resolved root is a store whose config declares `lifecycle:`
- **THEN** those actions are used

#### Scenario: Pointer config declares lifecycle
- **WHEN** a repo config contains `store: team` and `lifecycle:`
- **THEN** lifecycle validation fails with guidance to move `lifecycle:` into the Store config
