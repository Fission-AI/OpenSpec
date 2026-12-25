# Spec Delta

## ADDED Requirements

### Requirement: Allow Incomplete Tasks Option

The archive command SHALL support an `--allow-incomplete-tasks` flag that explicitly overrides the incomplete-task gate without bypassing unrelated confirmation prompts.

#### Scenario: Explicit override allows archiving incomplete tasks in text mode

- **WHEN** a user runs `openspec archive <change-name> --allow-incomplete-tasks` on a change with unchecked tracked tasks
- **THEN** the command displays a warning noting the incomplete task count and that archiving continues due to `--allow-incomplete-tasks`
- **AND** continues with the remaining archive steps, still requiring confirmation (or `--yes`) for confirmation prompts such as spec updates or `--no-validate`

#### Scenario: Explicit override records an archive warning in JSON mode

- **WHEN** a caller runs `openspec archive <change-name> --json --yes --allow-incomplete-tasks` (or `--json --skip-specs --allow-incomplete-tasks`) on a change with unchecked tracked tasks
- **THEN** the archive completes
- **AND** the JSON output includes an incomplete-task warning entry in `archive.warnings`

#### Scenario: Explicit override is accepted for shell completion

- **WHEN** shell completion metadata is generated for `openspec archive`
- **THEN** `--allow-incomplete-tasks` is advertised alongside the existing archive flags

## MODIFIED Requirements

### Requirement: Task Completion Check

The command SHALL verify task completion status before archiving to prevent premature archival. Passing `--yes` or `-y` SHALL NOT bypass this gate; non-interactive callers MUST either complete all tracked tasks or pass `--allow-incomplete-tasks`.

#### Scenario: Incomplete tasks found

- **WHEN** incomplete tasks are found (marked with `- [ ]`) during an interactive text run without `--yes` or `--allow-incomplete-tasks`
- **THEN** display all incomplete tasks to the user
- **AND** prompt for confirmation to continue
- **AND** default to "No" for safety

#### Scenario: All tasks complete

- **WHEN** all tracked tasks are complete OR no tracked tasks are found
- **THEN** proceed past the incomplete-task check without prompting for task completion

#### Scenario: Automation flag does not bypass incomplete tasks

- **WHEN** incomplete tasks are found and the caller passes `--yes` without `--allow-incomplete-tasks` (in text mode or `--json` mode)
- **THEN** refuse the archive with error code `archive_tasks_incomplete` before changing any main specs or moving the change directory
- **AND** instruct the caller to complete the remaining tasks first and name `--allow-incomplete-tasks` as the explicit override
- **AND** omit `--yes` and any ready-to-paste override command from the refusal fix text
- **AND** exit with a non-zero status code

#### Scenario: Non-interactive run without override refuses incomplete tasks

- **WHEN** incomplete tasks are found without `--allow-incomplete-tasks` and no confirmation answer can be read from stdin (or `--json` is used)
- **THEN** refuse the archive with error code `archive_tasks_incomplete` before changing any files
- **AND** sanitize control characters in the rendered change name
- **AND** instruct the caller to complete the remaining tasks first and name `--allow-incomplete-tasks` as the explicit override, without printing a ready-to-paste override command or suggesting `--yes`
- **AND** exit with a non-zero status code

### Requirement: Error Conditions

The command SHALL handle various error conditions gracefully.

#### Scenario: Handling errors

- **WHEN** errors occur
- **THEN** handle the following conditions:
  - Missing openspec/changes/ directory
  - Change not found
  - Archive target already exists
  - File system permissions issues
  - A confirmation prompt that cannot be answered because no answer can be read from stdin

#### Scenario: Confirmation cannot be answered

- **WHEN** a confirmation prompt other than the incomplete-task gate (such as spec updates, `--no-validate`, or interactive change selection) fails because no answer can be read from stdin, or requires `--yes` in `--json` mode
- **THEN** report which decision needed an answer
- **AND** suggest a rerun that adds `--yes` and reproduces the flags the caller already passed, including `--allow-incomplete-tasks` only when the caller passed it
- **AND** make no filesystem change
- **AND** exit with a non-zero status code

#### Scenario: Cancellation is not treated as a missing answer

- **WHEN** the user cancels a prompt with Ctrl-C
- **THEN** treat it as a cancellation rather than an unanswerable prompt
- **AND** preserve the existing cancellation behavior
