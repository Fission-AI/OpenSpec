# cli-artifact-workflow Specification

## Purpose
Define artifact workflow CLI behavior (`status`, `instructions`, `templates`, and setup flows) for scaffolded and active changes.

## Requirements

### Requirement: Status Command

The system SHALL display artifact completion status for a change, including scaffolded (empty) changes.

> **Fixes bug**: Previously required `proposal.md` to exist via `getActiveChangeIds()`.

#### Scenario: Show status with all states

- **WHEN** user runs `openspec status --change <id>`
- **THEN** the system displays each artifact with status indicator:
  - `[x]` for completed artifacts
  - `[ ]` for ready artifacts
  - `[-]` for blocked artifacts (with missing dependencies listed)

#### Scenario: Status shows completion summary

- **WHEN** user runs `openspec status --change <id>`
- **THEN** output includes completion percentage and count (e.g., "2/4 artifacts complete")

#### Scenario: Status JSON output

- **WHEN** user runs `openspec status --change <id> --json`
- **THEN** the system outputs JSON with changeName, schemaName, isPlanningComplete, isComplete, and artifacts array
- **AND** `isPlanningComplete` is true only when every non-skipped planning artifact exists
- **AND** a skipped artifact counts as satisfied without being created
- **AND** `isComplete` remains a compatibility alias with the same value

#### Scenario: Status JSON includes apply requirements

- **WHEN** user runs `openspec status --change <id> --json`
- **THEN** the system outputs JSON with:
  - `changeName`, `schemaName`, `isPlanningComplete`, `isComplete`, `artifacts` array
  - `applyRequires`: array of artifact IDs needed for apply phase

#### Scenario: Status JSON exposes each artifact's dependency edges

- **WHEN** user runs `openspec status --change <id> --json`
- **THEN** every entry in the `artifacts` array includes `requires`: the array of artifact IDs it directly depends on
- **AND** `requires` is present regardless of the artifact's status, so a `done` artifact still reports its dependencies (letting agents compute the transitive required set from status alone)

#### Scenario: Status lists artifacts in dependency order, declaration order breaking ties

- **WHEN** user runs `openspec status --change <id>` (text or `--json`)
- **THEN** artifacts appear in dependency order, so a dependency is never listed after something that requires it
- **AND** artifacts that become ready at the same time keep the order the schema declares them, rather than being reordered alphabetically
- **AND** the first `ready` entry is therefore the artifact to write next
- **AND** a blocked artifact's `missingDeps` uses that same order

#### Scenario: Status on scaffolded change

- **WHEN** user runs `openspec status --change <id>` on a change with no artifacts
- **THEN** system displays all artifacts with their status
- **AND** root artifacts (no dependencies) show as ready `[ ]`
- **AND** dependent artifacts show as blocked `[-]`

#### Scenario: Missing change parameter

- **WHEN** user runs `openspec status` without `--change`
- **THEN** the system displays an error with list of available changes
- **AND** includes scaffolded changes (directories without proposal.md)

#### Scenario: Unknown change

- **WHEN** user runs `openspec status --change unknown-id`
- **AND** directory `openspec/changes/unknown-id/` does not exist
- **THEN** the system displays an error listing all available change directories

### Requirement: Next Artifact Discovery

The workflow SHALL use `openspec status` output to determine what can be created next, rather than a separate next-command surface.

#### Scenario: Discover next artifacts from status output

- **WHEN** a user needs to know which artifact to create next
- **THEN** `openspec status --change <id>` identifies ready artifacts with `[ ]`
- **AND** the first `[ ]` entry is the schema's recommended next artifact
- **AND** no dedicated "next command" is required to continue the workflow

#### Scenario: Status names the command that moves the change forward

- **WHEN** a user runs `openspec status --change <id>` in text mode and a next step resolves
- **THEN** the output ends with a `Next:` line naming exactly one command to run
- **AND** that command is `openspec instructions <artifact> --change "<id>" --json` for the first ready artifact while any planning artifact is still ready
- **AND** it is `openspec instructions apply --change "<id>" --json` once every non-skipped planning artifact exists, printed after the completion line rather than in place of it, because that line alone reads as "you are done" while implementation tasks remain
- **AND** the named artifact is never one the change skipped, which satisfies its dependents but must not be created
- **AND** the artifact id comes from the resolved schema, so a project whose schema declares neither of the default artifact names still gets a usable command

#### Scenario: The named command carries the store selection

- **WHEN** the resolved root is a store
- **THEN** the `Next:` command includes `--store <id>`, so it resolves against the same root the status was read from rather than the pointer repo

#### Scenario: Both surfaces name the same command

- **WHEN** a next step resolves
- **THEN** the command printed on the `Next:` line and the command inside the JSON `nextSteps` sentence are derived from one resolution, so the two surfaces cannot name different commands
- **AND** the `Next:` line never appears in `--json` output, which stays parseable

#### Scenario: No next step resolves

- **WHEN** no artifact is ready and planning is not complete, or a change in an `--all` sweep failed to load
- **THEN** no `Next:` line is printed for it, rather than a guessed or shared command

### Requirement: Instructions Command

The system SHALL output enriched instructions for creating an artifact, including for scaffolded changes.

#### Scenario: Show enriched instructions

- **WHEN** user runs `openspec instructions <artifact> --change <id>`
- **THEN** the system outputs:
  - Artifact metadata (ID, output path, description)
  - Template content
  - Dependency status (done/missing)
  - Unlocked artifacts (what becomes available after completion)

#### Scenario: Instructions JSON output

- **WHEN** user runs `openspec instructions <artifact> --change <id> --json`
- **THEN** the system outputs JSON matching ArtifactInstructions interface

#### Scenario: Unknown artifact

- **WHEN** user runs `openspec instructions unknown-artifact --change <id>`
- **THEN** the system displays an error listing valid artifact IDs for the schema

#### Scenario: Artifact with unmet dependencies

- **WHEN** user requests instructions for a blocked artifact
- **THEN** the system displays instructions with a warning about missing dependencies

#### Scenario: Instructions on scaffolded change

- **WHEN** user runs `openspec instructions proposal --change <id>` on a scaffolded change
- **THEN** system outputs template and metadata for creating the proposal
- **AND** does not require any artifacts to already exist

### Requirement: Templates Command
The system SHALL show resolved template paths for all artifacts in a schema.

#### Scenario: List template paths with default schema
- **WHEN** user runs `openspec templates`
- **THEN** the system displays each artifact with its resolved template path using the default schema

#### Scenario: List template paths with custom schema
- **WHEN** user runs `openspec templates --schema tdd`
- **THEN** the system displays template paths for the specified schema

#### Scenario: Templates JSON output
- **WHEN** user runs `openspec templates --json`
- **THEN** the system outputs JSON mapping artifact IDs to template paths

#### Scenario: Template resolution source
- **WHEN** displaying template paths
- **THEN** the system indicates whether each template is from user override or package built-in

### Requirement: New Change Command
The system SHALL create new change directories with validation.

#### Scenario: Create valid change
- **WHEN** user runs `openspec new change add-feature`
- **THEN** the system creates `openspec/changes/add-feature/` directory

#### Scenario: Invalid change name
- **WHEN** user runs `openspec new change "Add Feature"` with invalid name
- **THEN** the system displays validation error with guidance

#### Scenario: Duplicate change name
- **WHEN** user runs `openspec new change existing-change` for an existing change
- **THEN** the system displays an error indicating the change already exists

#### Scenario: Create with description
- **WHEN** user runs `openspec new change add-feature --description "Add new feature"`
- **THEN** the system creates the change directory with description in README.md

### Requirement: Schema Selection
The system SHALL support custom schema selection for workflow commands.

#### Scenario: Default schema
- **WHEN** user runs workflow commands without `--schema`
- **THEN** the system uses the "spec-driven" schema

#### Scenario: Custom schema
- **WHEN** user runs `openspec status --change <id> --schema tdd`
- **THEN** the system uses the specified schema for artifact graph

#### Scenario: Unknown schema
- **WHEN** user specifies an unknown schema
- **THEN** the system displays an error listing available schemas

### Requirement: Output Formatting
The system SHALL provide consistent output formatting.

#### Scenario: Color output
- **WHEN** terminal supports colors
- **THEN** status indicators use colors: green (done), yellow (ready), red (blocked)

#### Scenario: No color output
- **WHEN** `--no-color` flag is used or NO_COLOR environment variable is set
- **THEN** output uses text-only indicators without ANSI colors

#### Scenario: Progress indication
- **WHEN** loading change state takes time
- **THEN** the system displays a spinner during loading

### Requirement: Schema Apply Block

The system SHALL support an `apply` block in schema definitions that controls when and how implementation begins.

#### Scenario: Schema with apply block

- **WHEN** a schema defines an `apply` block
- **THEN** the system uses `apply.requires` to determine which artifacts must exist before apply
- **AND** uses `apply.tracks` to identify the file for progress tracking (or null if none)
- **AND** uses `apply.instruction` for guidance shown to the agent

#### Scenario: Schema without apply block

- **WHEN** a schema has no `apply` block
- **THEN** the system requires all non-skipped artifacts to exist before apply is available
- **AND** once those artifacts exist, uses default instruction: "All required artifacts complete. Proceed with implementation."

### Requirement: Apply Instructions Command

The system SHALL generate schema-aware apply instructions via `openspec instructions apply`.

#### Scenario: Generate apply instructions

- **WHEN** user runs `openspec instructions apply --change <id>`
- **AND** all required artifacts (per schema's `apply.requires`) exist
- **THEN** the system outputs:
  - `contextFiles` mapping artifact IDs to arrays of concrete paths for all existing artifacts
  - Schema-specific instruction text
  - Progress tracking file path (if `apply.tracks` is set)

#### Scenario: Apply blocked by missing artifacts

- **WHEN** user runs `openspec instructions apply --change <id>`
- **AND** required artifacts are missing
- **THEN** the system indicates apply is blocked
- **AND** lists which artifacts must be created first

#### Scenario: Apply instructions JSON output

- **WHEN** user runs `openspec instructions apply --change <id> --json`
- **THEN** the system outputs JSON with:
  - `contextFiles`: object mapping artifact IDs to arrays of concrete paths for existing artifacts
  - `instruction`: the apply instruction text
  - `tracks`: path to progress file or null
  - `applyRequires`: list of required artifact IDs

### Requirement: Tool selection flag

The `artifact-experimental-setup` command SHALL accept a `--tool <tool-id>` flag to specify the target AI tool.

#### Scenario: Specify tool via flag

- **WHEN** user runs `openspec artifact-experimental-setup --tool cursor`
- **THEN** skill files are generated in `.cursor/skills/`
- **AND** command files are generated using Cursor's frontmatter format

#### Scenario: Missing tool flag

- **WHEN** user runs `openspec artifact-experimental-setup` without `--tool`
- **THEN** the system displays an error requiring the `--tool` flag
- **AND** lists valid tool IDs in the error message

#### Scenario: Unknown tool ID

- **WHEN** user runs `openspec artifact-experimental-setup --tool unknown-tool`
- **AND** the tool ID is not in `AI_TOOLS`
- **THEN** the system displays an error listing valid tool IDs

#### Scenario: Tool without skillsDir

- **WHEN** user specifies a tool that has no `skillsDir` configured
- **THEN** the system displays an error indicating skill generation is not supported for that tool

#### Scenario: Tool without command adapter

- **WHEN** user specifies a tool that has `skillsDir` but no command adapter registered
- **THEN** skill files are generated successfully
- **AND** command generation is skipped with informational message

### Requirement: Output messaging

The `openspec init` command SHALL display clear output about what was generated.

#### Scenario: Show target tool in output

- **WHEN** initialization creates or refreshes a tool configuration
- **THEN** output includes the tool name under `Created:` or `Refreshed:`, respectively

#### Scenario: Show generated paths

- **WHEN** initialization generates skills or commands
- **THEN** output summarizes their counts and destination directories
- **AND** only reports the types enabled by the selected profile and delivery mode

#### Scenario: Show skipped commands message

- **WHEN** initialization skips command generation due to a missing adapter
- **THEN** output includes message: "Commands skipped for: <tools> (no adapter)"
- **AND** `<tools>` lists the skipped tool IDs separated by commas

### Requirement: Status JSON provides planning context
The status command SHALL provide machine-readable planning context for changes.

#### Scenario: Reporting next steps
- **WHEN** a user runs `openspec status --change <id> --json`
- **THEN** the output SHALL include next step guidance for agents
- **AND** the guidance SHALL use plain action language

### Requirement: Status JSON action context
The status command SHALL expose action context that lets agents act without hardcoded filesystem assumptions.

#### Scenario: Repo-local action context
- **GIVEN** the change is repo-local
- **WHEN** a user runs `openspec status --change <id> --json`
- **THEN** status JSON SHALL preserve existing artifact status behavior
- **AND** it SHALL report a repo-local planning home for agents that use action context

### Requirement: Instructions use resolved planning paths
Artifact and apply instructions SHALL use resolved planning paths rather than hardcoded repo-local change paths.

#### Scenario: Repo-local artifact instructions
- **GIVEN** the change is repo-local
- **WHEN** a user runs `openspec instructions <artifact> --change <id> --json`
- **THEN** instruction output SHALL preserve existing repo-local paths

### Requirement: Workflow skills use CLI artifact context
Generated workflow skills SHALL use OpenSpec CLI output as the source of truth for artifact locations.

#### Scenario: Skills inspect status before artifact work
- **WHEN** a generated workflow skill needs to inspect or create artifacts for a change
- **THEN** it SHALL instruct the agent to run `openspec status --change <id> --json`
- **AND** it SHALL use returned planning context and artifact paths rather than assuming a repo-local change path

#### Scenario: Skills use instructions before writing artifacts
- **WHEN** a generated workflow skill is about to create or update an artifact
- **THEN** it SHALL instruct the agent to run `openspec instructions <artifact> --change <id> --json`
- **AND** it SHALL write to the resolved artifact path returned by the command

### Requirement: Apply instructions include current operation inputs

The system SHALL include current project context and apply operation guidance as separate optional fields in schema-aware apply instruction output without changing existing apply state behavior.

#### Scenario: Apply JSON contains context and guidance

- **WHEN** a user runs `openspec instructions apply --change <id> --json`
- **AND** config contains project context and `operations.apply.guidance`
- **THEN** the JSON contains separate `context` and `operationGuidance` fields
- **AND** preserves existing apply state, task, progress, context-file, reference, and root fields

#### Scenario: Apply text contains context and guidance

- **WHEN** a user runs `openspec instructions apply --change <id>` with configured context and apply guidance
- **THEN** text output labels project context as a required instruction input
- **AND** labels operation guidance as separate advisory input
- **AND** preserves the built-in apply instruction content

#### Scenario: Apply has artifact rules only

- **WHEN** config contains artifact rules but no apply operation guidance
- **THEN** apply instruction output does not expose artifact rules as operation guidance

#### Scenario: Apply reads current config

- **WHEN** config changes between two apply instruction calls
- **THEN** the second output reflects the current context and apply guidance

#### Scenario: Apply operation inputs are absent

- **WHEN** config has no non-empty context or apply guidance
- **THEN** apply output omits both optional fields
- **AND** otherwise matches existing apply behavior

### Requirement: Apply instructions name the task files

The JSON output of `openspec instructions apply` SHALL include `trackingFiles`: the absolute path of every existing file that holds the change's tracked tasks, as resolved from the schema's `apply.tracks`. Each file SHALL appear once, whether or not it could be read. `progress` continues to be counted from the files that could be read.

#### Scenario: One task file

- **WHEN** a user runs `openspec instructions apply --change <id> --json`
- **AND** the schema tracks tasks in a single `tasks.md`
- **THEN** `trackingFiles` lists that file's absolute path and nothing else

#### Scenario: Several task files

- **WHEN** the schema's tracked tasks resolve to more than one file for the change
- **THEN** `trackingFiles` lists every one of those files once
- **AND** it lists no other artifact's files, whatever the tracked artifact's ID

#### Scenario: Schema without task tracking

- **WHEN** the schema configures no task tracking
- **THEN** `trackingFiles` is an empty list
- **AND** `taskTrackingConfigured` is `false`

#### Scenario: Task file not created yet

- **WHEN** the schema configures task tracking and no tracked file exists for the change yet
- **THEN** `trackingFiles` is an empty list
- **AND** the reply reports the change as blocked, as it does today

#### Scenario: Task file cannot be read

- **WHEN** a tracked file exists and cannot be read
- **THEN** `trackingFiles` still lists it
- **AND** `unavailableTrackingFiles` lists the same path with the reason

#### Scenario: Paths on Windows

- **WHEN** the command runs on Windows
- **THEN** each `trackingFiles` entry is an absolute path in the platform's own form, with its drive and backslash separators
- **AND** the file can be opened with that path as given

### Requirement: The task list stays in the reply until the next major version

For every release in the current major version, the JSON output of `openspec instructions apply` SHALL keep the parsed `tasks` list with the fields it has today: `id`, `description`, `done`, `sourcePath` and `line`. The agent contract documentation SHALL mark `tasks` as deprecated and SHALL name `trackingFiles` as its replacement.

#### Scenario: Existing readers keep working

- **WHEN** a skill or script written for an earlier release reads `tasks` from the reply
- **THEN** it finds the same list, with the same fields and values, that the earlier release returned for the same change

#### Scenario: The docs say the list is going away

- **WHEN** a user reads the description of `instructions apply --json` in the agent contract documentation
- **THEN** it lists `trackingFiles`
- **AND** it says `tasks` is deprecated, that it will be removed in the next major version, and that readers should use `trackingFiles` and `progress`

#### Scenario: No warning at run time

- **WHEN** a user runs `openspec instructions apply --change <id> --json`
- **THEN** the command prints no deprecation warning
- **AND** stdout still carries exactly one JSON document
