# store-checkout-location Specification

## Purpose

Decides which checkout of a store a command uses, so each Git worktree of a project can plan in its own copy, and reports how that checkout was found.

## Requirements

### Requirement: Declare a store checkout path in project config

The system SHALL let a project's `openspec/config.yaml` declare where its copy of a store lives, as `store: { id, path, remote }` and as `path` on a `references:` map entry. `path` and `remote` are optional. A relative `path` SHALL resolve against the directory that holds the `openspec/` directory.

#### Scenario: Pointer with a relative path

- **WHEN** a config-only project declares `store: { id: team-plans, path: .planning }` and a healthy checkout of `team-plans` exists at `.planning` in the project
- **THEN** commands run anywhere inside the project use that checkout as the OpenSpec root

#### Scenario: Plain store id still works

- **WHEN** a project declares `store: team-plans`
- **THEN** the store resolves as it did before this capability existed

#### Scenario: Mapping without a path

- **WHEN** a project declares `store: { id: team-plans }`
- **THEN** it behaves like `store: team-plans`

#### Scenario: Malformed mapping

- **WHEN** the `store:` mapping has no string `id`, an empty or non-string `path`, or a key other than `id`, `path` and `remote`
- **THEN** the command fails with `invalid_store_pointer` and writes nothing

### Requirement: Resolve a store id to one checkout

The system SHALL resolve a store id in this order: a path the invoking project declares for that id, then the store checkout the command runs inside when its id matches, then the machine registry. The same order SHALL apply to `--store <id>`, the project's `store:` pointer and the default store.

#### Scenario: Two worktrees with their own copies

- **WHEN** two worktrees of a project each declare `path: .planning` and each hold a checkout there
- **THEN** a change created in one worktree exists only in that worktree's copy
- **AND** the registered checkout is not written

#### Scenario: Flag inside a project that declares a path

- **WHEN** a command passes `--store <id>` inside a project that declares a path for that id
- **THEN** the declared checkout is used

#### Scenario: Flag inside a second checkout of the store

- **WHEN** a command passes `--store <id>` from inside an unregistered checkout of store `<id>`
- **THEN** that checkout is used, not the registered one

#### Scenario: Enclosing checkout has another id

- **WHEN** a command passes `--store <id>` from inside a checkout of a different store
- **THEN** the registry resolves the id

#### Scenario: Declarations of an ancestor project

- **WHEN** a project sits inside another project that declares a path for the same id
- **THEN** only the nearest project's declaration applies

### Requirement: Never fall back from a declared path

The system SHALL treat a declared path as the only location that project may use for the id. It SHALL NOT use the registry when the declared checkout is missing or wrong, and it SHALL NOT create the checkout.

#### Scenario: Checkout missing

- **WHEN** nothing exists at the declared path
- **THEN** the command fails with `store_checkout_missing` and target `store.path`
- **AND** nothing is written anywhere

#### Scenario: Wrong store at the path

- **WHEN** the declared path holds a checkout of a different store id
- **THEN** the command fails and names both ids

### Requirement: Offer the command that creates a missing checkout

The system SHALL attach a `fix` to `store_checkout_missing`. When the store is registered, the fix SHALL be a `git worktree add` from the registered checkout to the declared path. Otherwise, when a shell-safe `remote` is declared, it SHALL be a `git clone` to the declared path. Otherwise it SHALL say in words where to put the checkout.

#### Scenario: Project on a branch the store lacks

- **WHEN** the project is on branch `add-login` and the store has no such branch
- **THEN** the fix creates the worktree with `-b add-login`

#### Scenario: Branch exists and is free

- **WHEN** the store already has the project's branch and no worktree holds it
- **THEN** the fix checks that branch out

#### Scenario: Branch held by another worktree

- **WHEN** a worktree of the store already holds the project's branch
- **THEN** the fix creates a branch named after the project folder and the branch

#### Scenario: Detached project

- **WHEN** the project has no current branch
- **THEN** the fix uses `--detach`

#### Scenario: Agent meets the error

- **WHEN** a workflow skill's root check returns `store_checkout_missing`
- **THEN** the skill runs the `fix` command as given, tells the user, and repeats the check
- **AND** it stops and shows the error when the fix fails

### Requirement: Resolve references that declare a path

The system SHALL resolve a `references:` entry that has a `path` against the resolved root's directory, without consulting the registry.

#### Scenario: Reference checkout present

- **WHEN** a reference declares a path that holds a healthy checkout of its id
- **THEN** its specs are indexed from that checkout

#### Scenario: Reference checkout missing

- **WHEN** nothing exists at a reference's declared path
- **THEN** the reference is reported as unresolved with a warning, and the command continues

### Requirement: Report how the store was found

The system SHALL report the source of a store resolved by a declared path or an enclosing checkout.

#### Scenario: JSON root block

- **WHEN** a command prints a JSON root block for a store found by a declared path
- **THEN** the block carries `store_location` with `source: project` and `defined_in` naming the config file
- **AND** a store found through the registry carries no `store_location`

#### Scenario: Doctor

- **WHEN** `openspec doctor` runs for a store found by a declared path or an enclosing checkout
- **THEN** it prints a `Found by` line under the store

#### Scenario: Copy not ignored

- **WHEN** the declared checkout sits inside the declaring Git repository and that repository does not ignore it
- **THEN** `openspec doctor` warns with `store_checkout_not_ignored` and names the line to add to `.gitignore`

#### Scenario: Store list inside the project

- **WHEN** `openspec store list` runs inside a project that declares a path for a store
- **THEN** that store's location is the declared checkout, with the declaring config file and the registered location alongside
