# store-checkout-binding Specification

## Purpose

Lets a project give each copy of its code (a Git worktree, a clone, or any other project directory) its own checkout of the planning store, so parallel agents never share one store checkout.

## Requirements

### Requirement: Declare the store checkout mode

The system SHALL accept `store:` in `openspec/config.yaml` (or `config.yml`) as a store id, or as a map with a required `id` and an optional `checkout` of `shared` or `dedicated`. A plain id and `checkout: shared` SHALL use the registered checkout exactly as before the map form existed. `checkout: dedicated` SHALL require a checkout binding for the current project directory.

#### Scenario: Plain id

- **WHEN** config declares `store: team-specs`
- **THEN** commands resolve to the registered checkout of `team-specs`
- **AND** no binding is read or required

#### Scenario: Map with shared checkout

- **WHEN** config declares `store: { id: team-specs, checkout: shared }` or a map with only `id`
- **THEN** commands resolve to the registered checkout of `team-specs`

#### Scenario: Map with dedicated checkout

- **WHEN** config declares `store: { id: team-specs, checkout: dedicated }`
- **THEN** commands resolve through the checkout binding of the current project directory

#### Scenario: Config file named config.yml

- **WHEN** the map form is declared in `openspec/config.yml`
- **THEN** it behaves the same as in `openspec/config.yaml`

### Requirement: Reject a store map that cannot be trusted

The system SHALL fail with `invalid_store_pointer` when the `store:` map has an unknown key, an unknown `checkout` value, or no string `id`. It SHALL NOT fall back to a default checkout mode.

#### Scenario: Unknown checkout value

- **WHEN** config declares `store: { id: team-specs, checkout: isolated }`
- **THEN** commands fail with `invalid_store_pointer`
- **AND** the message names the config file

#### Scenario: Unknown key

- **WHEN** config declares `store: { id: team-specs, chekout: dedicated }`
- **THEN** commands fail with `invalid_store_pointer`

#### Scenario: Store flag with a bad map

- **WHEN** a command runs with `--store team-specs` in a project whose `store:` map cannot be trusted
- **THEN** it fails with `invalid_store_pointer` and does not use the registered checkout

#### Scenario: Missing id

- **WHEN** config declares `store: { checkout: dedicated }`
- **THEN** commands fail with `invalid_store_pointer`

### Requirement: Record the checkout binding inside the project

The system SHALL record a binding as the store id, the bound checkout path, and the project directory it was made for. The binding SHALL live in `openspec/.local/` inside the project, and that folder SHALL ignore its own contents in Git so nothing in it is committed and no `.gitignore` edit is needed. Only `openspec store bind` and `openspec store unbind` SHALL write or remove it.

#### Scenario: Binding location

- **WHEN** a checkout is bound for a project
- **THEN** the binding file is `openspec/.local/store-checkout.yaml` under the project root
- **AND** `openspec/.local/.gitignore` ignores everything in that folder
- **AND** `git status` in the project reports no new files

#### Scenario: Paths are stored in canonical form

- **WHEN** a binding is written on any platform, including Windows
- **THEN** the checkout path and project path are absolute, with symlinks resolved, using the platform's path separators

### Requirement: Bind a checkout to the project directory

`openspec store bind <path>` SHALL bind a healthy checkout of the declared store to the project that declares it. The checkout's store metadata SHALL carry the declared store id. A relative path SHALL resolve from the directory the command runs in. The command SHALL work whether or not the store is registered on the machine.

#### Scenario: Bind a valid checkout

- **WHEN** `openspec store bind <path>` names a healthy checkout of the declared store
- **THEN** the binding is written and the command reports the store, project, checkout path, and binding file

#### Scenario: Bind from a subfolder

- **WHEN** the command runs in a subfolder of the project
- **THEN** the binding is written under the project root that declares the store
- **AND** nothing is created in the subfolder

#### Scenario: Relative path

- **WHEN** the command runs in a subfolder with a relative `<path>`
- **THEN** the path resolves from that subfolder and the binding stores the absolute path

#### Scenario: Store not registered

- **WHEN** the declared store is not registered on the machine
- **THEN** the bind succeeds

#### Scenario: Checkout inside the project

- **WHEN** the checkout is at `openspec/.local/<store-id>` inside the project
- **THEN** the bind succeeds and `git status` in the project stays clean

#### Scenario: Two projects bind one checkout

- **WHEN** two project directories bind the same checkout
- **THEN** both binds succeed

### Requirement: Refuse a bind that is not safe

`openspec store bind` SHALL refuse the globally registered checkout of the store, with no override. It SHALL refuse a path that does not exist, is not a healthy OpenSpec root, has no store metadata, or belongs to another store. It SHALL refuse a project that does not declare a dedicated store checkout. A refused bind SHALL leave no binding behind.

#### Scenario: Registered checkout

- **WHEN** `<path>` is the registered checkout of the declared store
- **THEN** the command fails with `store_bind_registered_checkout`
- **AND** no binding file exists afterward

#### Scenario: Checkout of another store

- **WHEN** `<path>` is a checkout whose metadata names a different store
- **THEN** the command fails with `store_bind_not_a_checkout`

#### Scenario: Missing path

- **WHEN** `<path>` does not exist
- **THEN** the command fails with `store_bind_path_missing`

#### Scenario: Project uses the shared checkout

- **WHEN** the project declares `store: team-specs`
- **THEN** the command fails with `store_bind_not_dedicated`

#### Scenario: Nested Git checkout

- **WHEN** the command runs in a nested Git checkout that has no `openspec/` of its own
- **THEN** the command fails with `store_checkout_project_mismatch`
- **AND** the enclosing project's binding is unchanged

### Requirement: Rebind only after unbind

Binding the path that is already bound SHALL succeed and change nothing. Binding a different path while a binding exists SHALL fail with `store_bind_already_bound` until `openspec store unbind` runs.

#### Scenario: Same path again

- **WHEN** `openspec store bind <path>` runs twice with the same path
- **THEN** the second run succeeds and reports that nothing changed

#### Scenario: Different path

- **WHEN** a binding exists and `openspec store bind` names another checkout
- **THEN** the command fails with `store_bind_already_bound`
- **AND** the existing binding is unchanged

### Requirement: Unbind forgets the binding only

`openspec store unbind` SHALL remove the binding of the current project directory. It SHALL NOT delete or change the checkout, including a checkout inside the project.

#### Scenario: Unbind

- **WHEN** `openspec store unbind` runs in a bound project
- **THEN** the binding file is removed
- **AND** the checkout and its files still exist

#### Scenario: Nothing to unbind

- **WHEN** `openspec store unbind` runs in a project with no binding
- **THEN** the command succeeds and reports that there was no binding

### Requirement: Resolve a dedicated project to its bound checkout

Every command that resolves an OpenSpec root, reads included, SHALL use the bound checkout in a dedicated project with a valid binding. `root.source` SHALL be `declared`, and the output SHALL name the binding file.

#### Scenario: Valid binding

- **WHEN** a command runs with `--json` in a dedicated project with a valid binding
- **THEN** `root.path` is the bound checkout, `root.source` is `declared`, and `root.binding` is the binding file

#### Scenario: Each project directory has its own checkout

- **WHEN** two worktrees of one repository each bind a different checkout and each creates a change
- **THEN** each change exists only in that worktree's checkout
- **AND** the registered checkout is unchanged

#### Scenario: Branch switch

- **WHEN** the project directory switches Git branches and the config still declares the dedicated store
- **THEN** commands keep resolving to the same bound checkout

### Requirement: Fail when a dedicated project has no binding

A command in a dedicated project with no binding SHALL fail with `store_checkout_unbound` and SHALL NOT use the registered checkout. The error SHALL carry a `fix` that tells an agent to create a separate checkout, suggests `openspec/.local/<store-id>` inside the project as the default location, and names `openspec store bind`. The `fix` SHALL contain no Git commands, branch names, or required locations.

#### Scenario: No binding

- **WHEN** any root-resolving command runs with `--json` in an unbound dedicated project
- **THEN** it exits non-zero with `"root": null` and a status entry with code `store_checkout_unbound`
- **AND** nothing is written to the registered checkout

#### Scenario: Facts as fields

- **WHEN** the store is registered on the machine
- **THEN** the error's `store` object has `id`, `project`, `registered_path`, and `remote` when the registered checkout has one

#### Scenario: Store not registered

- **WHEN** the store is not registered on the machine
- **THEN** the error's `store` object has only `id` and `project`
- **AND** the `fix` does not mention a registered checkout

### Requirement: Fail when the binding is broken

A command in a dedicated project SHALL fail with `store_checkout_binding_invalid` when the bound checkout is gone, is unhealthy, belongs to another store, is the registered checkout, or when the binding was made for another directory or cannot be read. The `fix` SHALL tell the agent to stop and report, and not to create a replacement.

#### Scenario: Checkout moved or deleted

- **WHEN** the bound checkout no longer exists at the recorded path
- **THEN** commands fail with `store_checkout_binding_invalid`

#### Scenario: Copied project directory

- **WHEN** a bound project directory is copied to another path and a command runs in the copy
- **THEN** the command fails with `store_checkout_binding_invalid`
- **AND** the message says the binding was made for another directory

#### Scenario: Wrong store

- **WHEN** the config now declares a different store id than the binding records
- **THEN** commands fail with `store_checkout_binding_invalid`

#### Scenario: Restored checkout

- **WHEN** a moved checkout is moved back to the recorded path
- **THEN** commands resolve to it again with no rebind

### Requirement: Keep a binding inside its Git checkout

In a dedicated project, a command that runs in a nested Git checkout with no `openspec/` of its own SHALL fail with `store_checkout_project_mismatch`. This SHALL apply to nested worktrees, nested clones, and submodules. Projects that use the shared checkout SHALL be unaffected.

#### Scenario: Nested worktree without openspec

- **WHEN** a command runs in a worktree created inside a bound dedicated project, on a branch with no `openspec/` folder
- **THEN** it fails with `store_checkout_project_mismatch`

#### Scenario: Plain subfolder

- **WHEN** a command runs in an ordinary subfolder of a bound dedicated project
- **THEN** it resolves to the bound checkout

#### Scenario: Project in a monorepo subfolder

- **WHEN** the project that declares the store is a subfolder of a larger Git repository
- **THEN** commands in that project resolve through its own binding

#### Scenario: Shared project

- **WHEN** a command runs in a nested Git checkout inside a project that declares `store: team-specs`
- **THEN** it resolves to the registered checkout as before

### Requirement: Store flag follows the binding and the enclosing checkout

`--store <id>` SHALL resolve to the enclosing checkout when the command runs inside a checkout of that store. Otherwise, when it runs in a dedicated project that declares that store, it SHALL resolve through the binding or fail the same way as without the flag. Otherwise it SHALL resolve to the registered checkout.

#### Scenario: Flag in a bound dedicated project

- **WHEN** a command runs with `--store team-specs` in a bound project that declares `team-specs` as dedicated
- **THEN** it resolves to the bound checkout

#### Scenario: Flag in an unbound dedicated project

- **WHEN** a command runs with `--store team-specs` in an unbound project that declares `team-specs` as dedicated
- **THEN** it fails with `store_checkout_unbound`

#### Scenario: Flag inside a checkout of the store

- **WHEN** a command runs with `--store team-specs` from inside a checkout of `team-specs` that is not the registered one
- **THEN** it resolves to that checkout

#### Scenario: Flag elsewhere

- **WHEN** a command runs with `--store team-specs` outside any checkout of the store and outside a dedicated project that declares it
- **THEN** it resolves to the registered checkout

### Requirement: References keep resolving through the registry

The checkout mode SHALL affect only the declared `store:`. Stores named under `references:` SHALL keep resolving to their registered checkouts.

#### Scenario: Bound checkout declares references

- **WHEN** the bound checkout's config lists a store under `references:`
- **THEN** that reference resolves to its registered checkout

### Requirement: Doctor shows the binding

`openspec doctor` SHALL show the bound checkout path and the binding file when the root is a dedicated checkout.

#### Scenario: Doctor in a bound project

- **WHEN** `openspec doctor` runs in a bound dedicated project
- **THEN** the report shows the bound checkout path and the binding file path
- **AND** with `--json`, `root.path` is the bound checkout and `root.binding` is the binding file

#### Scenario: Doctor in an unbound project

- **WHEN** `openspec doctor` runs in an unbound dedicated project
- **THEN** it fails with `store_checkout_unbound`

### Requirement: Diagnostics say who recovers

A root error SHALL be able to carry `recovery`. `agent` SHALL mean an agent may carry out the `fix` unasked and retry. `user` SHALL mean the agent stops and reports. `store_checkout_unbound` SHALL carry `agent`. `store_checkout_binding_invalid` and `store_checkout_project_mismatch` SHALL carry `user`. A diagnostic without the field SHALL keep its existing handling. The project check shared by every workflow skill and the router SHALL state one rule for the field and no rule per error code.

#### Scenario: Unbound directory

- **WHEN** an agent runs a workflow skill in an unbound dedicated project, whether or not the user asked for OpenSpec by name
- **THEN** it creates a checkout, binds it, tells the user what it set up, retries the failed command, and continues

#### Scenario: Broken binding

- **WHEN** an agent runs a workflow skill and a command reports `store_checkout_binding_invalid`
- **THEN** it stops and shows the user the message and fix
- **AND** it does not create a replacement checkout

#### Scenario: Every JSON command carries the field

- **WHEN** any root-resolving command fails with `--json` in an unbound dedicated project, including `status --change`
- **THEN** its status entry has `"recovery": "agent"`
