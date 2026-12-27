# Spec Delta

## ADDED Requirements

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
