## ADDED Requirements

### Requirement: Missing workflow skills

When a request needs a workflow skill that isn't installed, the router SHALL tell the user which skill it needs and how to add it, and SHALL leave that work undone rather than carry it out some other way. The router SHALL do the work another way only when the user explicitly asks for it, such as by asking for a specific CLI command.

#### Scenario: One step whose skill is missing

- **WHEN** the user asks the router to sync a change's specs and the sync skill isn't installed
- **THEN** the router names the sync skill and says it can be added with `openspec config profile`, then `openspec update`
- **AND** no spec or change file is modified

#### Scenario: A later step's skill is missing

- **WHEN** the user asks to implement a change and then verify it, and the verify skill isn't installed
- **THEN** the router implements the change with the apply skill
- **AND** stops before verifying, names the verify skill and how to add it, and says verification is what remains

#### Scenario: The first step's skill is missing

- **WHEN** the user asks to verify a change and then archive it, and the verify skill isn't installed
- **THEN** the router stops before any step and names the verify skill and how to add it
- **AND** the change is not archived

#### Scenario: Upgrading removes the retired instructions

- **WHEN** a project or machine-wide install from an earlier release still has the router's `references/without-skills.md`
- **AND** the user runs `openspec update`
- **THEN** the router's folder holds only the files the current release ships
