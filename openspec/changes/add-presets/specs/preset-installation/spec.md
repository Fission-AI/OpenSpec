# Spec Delta

## Purpose

Gets the preset collections a project links onto each machine that needs them, including teammates' machines, CI and cloud agents, at exactly the commit the project pins.

## ADDED Requirements

### Requirement: Download linked preset collections automatically

When a project links a preset collection from a git repo, and it isn't on the machine at the pinned commit, the next command that uses the project SHALL download it before doing anything else. `openspec preset add` and `openspec preset update` download only what they need.

#### Scenario: Teammate pulls a project that links presets

- **WHEN** a teammate pulls the project and runs `openspec status` for the first time
- **THEN** OpenSpec downloads the preset collection at the pinned commit and then shows the status

#### Scenario: Preset collection is already downloaded

- **WHEN** the preset collection is on the machine at the pinned commit
- **THEN** commands use that copy without going online

#### Scenario: JSON output

- **WHEN** a command run with `--json` downloads a preset collection
- **THEN** standard output contains only the command's JSON

#### Scenario: Commands that don't need presets

- **WHEN** the user runs `openspec init`, `openspec update`, `openspec doctor`, `openspec --version` or `--help`, or presses Tab for shell completion
- **THEN** nothing is downloaded

### Requirement: Keep downloads outside the project

The system SHALL keep downloaded preset collections in a `presets` folder in OpenSpec's global data directory, with one copy per commit. Projects on the machine that pin the same commit share a copy.

#### Scenario: macOS and Linux

- **WHEN** a preset collection is downloaded on macOS or Linux, and `XDG_DATA_HOME` isn't set
- **THEN** it's stored under `~/.local/share/openspec/presets/`

#### Scenario: Windows

- **WHEN** a preset collection is downloaded on Windows, and `XDG_DATA_HOME` isn't set
- **THEN** it's stored under `%LOCALAPPDATA%\openspec\presets\`

#### Scenario: Custom data directory

- **WHEN** `XDG_DATA_HOME` is set, on any platform
- **THEN** downloads are stored under its `openspec` folder, in `presets`

#### Scenario: Project files stay the same

- **WHEN** a preset collection is downloaded
- **THEN** no files in the project are added or changed

#### Scenario: Projects pin different commits

- **WHEN** two projects on one machine pin different commits of the same preset collection
- **THEN** each project uses its own commit

### Requirement: Stop when a preset collection isn't available

When a linked preset collection can't be downloaded or found, the command SHALL stop with an error that names the preset collection, the reason and what to do. It MUST exit with a non-zero status and make no changes to the project. This applies even to a command for a change that doesn't use that preset collection. `openspec preset add` and `openspec preset update` stop only if they need that preset collection themselves, so they can fix a broken link.

#### Scenario: No internet access

- **WHEN** a preset collection needs downloading and the machine can't reach its git host
- **THEN** the error suggests running `openspec list` somewhere with internet access, or linking a local clone by replacing `repo` and `sha` with `path` in `config.yaml`

#### Scenario: No access to a private preset collection

- **WHEN** the user's Git credentials don't give access to the preset collection
- **THEN** the command stops with an error, without waiting for a username or password

#### Scenario: Commit doesn't exist

- **WHEN** the preset collection doesn't have the pinned commit
- **THEN** the error names the commit, and says to run `openspec preset update`

#### Scenario: Download takes too long

- **WHEN** a download doesn't finish within the time limit
- **THEN** the command stops with an error that says it timed out

#### Scenario: Git isn't installed

- **WHEN** a preset collection needs downloading and Git isn't installed
- **THEN** the error says to install Git

#### Scenario: Local folder is missing

- **WHEN** an entry's `path` doesn't exist on this machine
- **THEN** the error names the path, and says how to link the preset from a repo with `openspec preset add`

#### Scenario: Change doesn't use that preset collection

- **WHEN** a linked preset collection isn't available, and a command works on a change that uses another preset or none
- **THEN** the command still stops with the error

#### Scenario: JSON output

- **WHEN** a command run with `--json` can't get a preset collection
- **THEN** it reports the error in its JSON output, with a `code` that starts with `preset_`

### Requirement: Use only complete downloads

The system SHALL use a downloaded preset collection only after the whole download has succeeded.

#### Scenario: Download is interrupted

- **WHEN** a download is interrupted partway
- **THEN** the next command downloads the preset collection again

#### Scenario: Two commands download at once

- **WHEN** two commands need the same preset collection at the same time
- **THEN** both use a complete copy

### Requirement: Accept only safe repository URLs

The system SHALL download preset collections only from HTTPS and SSH repository URLs. It SHALL refuse an HTTPS URL that contains a username or password, because either could be a token, and an SSH URL that contains a password.

#### Scenario: HTTPS or SSH URL

- **WHEN** an entry's `repo` is `https://github.com/acme/presets` or `git@github.com:acme/presets.git`
- **THEN** OpenSpec downloads it using the user's existing Git credentials

#### Scenario: Another kind of URL

- **WHEN** an entry's `repo` uses another scheme, or starts with `-`
- **THEN** the command stops with an error before running Git

#### Scenario: HTTPS URL contains a username or password

- **WHEN** an entry's `repo` is an HTTPS URL with a username or password, such as `https://user@github.com/acme/presets`
- **THEN** the command stops with an error that says to remove the `@` and everything between it and `https://`, without printing what was there

#### Scenario: SSH URL contains a password

- **WHEN** an entry's `repo` is an SSH URL with a password, such as `ssh://git:password@github.com/acme/presets`
- **THEN** the command stops with an error that says to remove the password, without printing it
