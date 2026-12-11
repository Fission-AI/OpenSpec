## ADDED Requirements

### Requirement: Init in a project with a dedicated store checkout

The command SHALL install agent integrations in a project whose config declares `store: { id, checkout: dedicated }` whether or not the project directory has a store checkout binding. It SHALL NOT create a local planning root, a binding, or a checkout in that project.

#### Scenario: Dedicated project with no binding

- **WHEN** `openspec init` runs at the root of a project that declares a dedicated store checkout and has no binding
- **THEN** the selected agent integrations are installed
- **AND** the command exits with code 0
- **AND** no `openspec/specs`, `openspec/changes`, or binding file is created

#### Scenario: Dedicated project with a binding

- **WHEN** `openspec init` runs at the root of a dedicated project that has a valid binding
- **THEN** the selected agent integrations are installed
- **AND** the binding and the bound checkout are left unchanged
