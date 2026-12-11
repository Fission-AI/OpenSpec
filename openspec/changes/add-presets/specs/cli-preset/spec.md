# Spec Delta

## Purpose

Provides the `openspec preset` commands for linking presets to a project, moving them to newer versions, and turning a project's own setup into a preset that other projects can use.

## ADDED Requirements

### Requirement: Link presets with a command

`openspec preset add <preset...> <repo-or-path>` SHALL link the named presets in the project's `config.yaml`. At least one preset MUST be named. An existing folder on this machine is linked by path, and anything else is treated as a repository URL.

#### Scenario: Add from a repo

- **WHEN** the user runs `openspec preset add strict-tdd https://github.com/acme/presets`
- **THEN** `config.yaml` gets an entry with that `repo`, the latest commit on its default branch as `sha`, and `use: [strict-tdd]`

#### Scenario: Add from a local folder

- **WHEN** the user runs `openspec preset add strict-tdd ../presets` and that folder exists
- **THEN** `openspec/config.yaml` gets an entry with the folder's path from its own folder, `path: ../../presets`, and `use: [strict-tdd]`

#### Scenario: Add from a local folder, in a subfolder of the project

- **WHEN** the user runs `openspec preset add strict-tdd ../../presets` in the project's `src` folder
- **THEN** `config.yaml` gets an entry with `path: ../../presets`, the same as when the command runs in the project's folder

#### Scenario: Add from a local folder, by its absolute path

- **WHEN** the user runs `openspec preset add strict-tdd /Users/you/presets` and that folder exists
- **THEN** `config.yaml` gets an entry with that absolute `path`

#### Scenario: Add from a local folder on Windows

- **WHEN** the user runs `openspec preset add strict-tdd ..\presets` on Windows and that folder exists
- **THEN** `config.yaml` gets an entry with `path: ../../presets`

#### Scenario: Preset collection is already linked

- **WHEN** the user adds another preset from a repo the project already links
- **THEN** the preset is added to that entry's `use` list and its `sha` stays the same

#### Scenario: Preset is newer than the linked commit

- **WHEN** the user adds a preset from a repo the project already links, and the preset isn't in the repo at that entry's `sha`
- **THEN** the command stops with an error that says the preset isn't at the commit the project links, and suggests `openspec preset update`

#### Scenario: Add several presets

- **WHEN** the user runs `openspec preset add strict-tdd lightweight-tdd ../presets`
- **THEN** both presets are linked from that folder

#### Scenario: Preset or preset collection is missing

- **WHEN** the user runs `openspec preset add` with only one argument
- **THEN** the command stops with an error that says to give at least one preset and then the repo or path

#### Scenario: Preset collection can't be downloaded

- **WHEN** the user adds a preset from a repo, and its preset collection can't be downloaded
- **THEN** the command stops with an error that names the preset collection and the reason, and leaves `config.yaml` unchanged

#### Scenario: Preset can't be used

- **WHEN** a named preset isn't in the preset collection, or isn't a valid preset
- **THEN** the command stops with an error and leaves `config.yaml` unchanged

#### Scenario: Preset's lifecycle action clashes with the project's

- **WHEN** a named preset and the project each define a lifecycle action named `verify-tests`
- **THEN** the command stops with an error that names the action and both files, and leaves `config.yaml` unchanged

#### Scenario: New changes get a different default

- **WHEN** linking a preset changes what new changes use by default
- **THEN** the command says so, for example that new changes now use `strict-tdd` instead of `spec-driven`

#### Scenario: The rest of the config stays the same

- **WHEN** the command edits `config.yaml`
- **THEN** a new `presets` list goes at the top, and other settings and comments stay as they were

### Requirement: Refuse to link a second preset with the same name

`openspec preset add` SHALL stop with an error, and leave `config.yaml` unchanged, when a named preset has the same name as one linked from another preset collection. The exception is adding from a repo a preset that's linked from a local folder.

#### Scenario: Both preset collections are repos

- **WHEN** the project links `strict-tdd` from one repo and the user adds `strict-tdd` from another
- **THEN** the command stops with an error that names the preset and the preset collection it's already linked from

#### Scenario: Adding from a local folder

- **WHEN** the project links `strict-tdd` from a repo and the user adds `strict-tdd` from a local folder
- **THEN** the command stops with an error that says to edit `config.yaml` by hand to use the local folder

### Requirement: Replace a local link with a repo link

When the user adds from a repo a preset that's linked from a local folder, `openspec preset add` SHALL replace the local link and say what it replaced.

#### Scenario: Replace the only preset from a folder

- **WHEN** `config.yaml` links only `strict-tdd` from a local folder, and the user adds `strict-tdd` from a repo
- **THEN** the `path` entry is replaced by a `repo` entry

#### Scenario: Folder has other linked presets

- **WHEN** `config.yaml` links `strict-tdd` and `lightweight-tdd` from a local folder, and the user adds `strict-tdd` from a repo
- **THEN** `strict-tdd` is linked from the repo and `lightweight-tdd` stays linked from the folder

#### Scenario: Default stays the same

- **WHEN** the replaced preset was the project's default for new changes
- **THEN** it's still the default

### Requirement: Move presets to the latest version

`openspec preset update [<repo>]` SHALL move one linked repo, or all of them, to the latest commit on its default branch, and print what changed in the linked presets and the schemas they use. Preset collections linked by path stay as they are.

#### Scenario: Update one preset collection

- **WHEN** the user runs `openspec preset update <repo>`
- **THEN** that entry's `sha` moves to the latest commit and other entries stay the same

#### Scenario: Update all preset collections

- **WHEN** the user runs `openspec preset update`
- **THEN** every linked repo's `sha` moves to its latest commit

#### Scenario: Show what changed

- **WHEN** an update changes a linked preset or its schema
- **THEN** the output shows the old and new commits and the changes to each preset, so the user can put it in a pull request description
- **AND** it names only the linked presets that changed, or whose schema did

#### Scenario: Already up to date

- **WHEN** a preset collection is already at the latest commit
- **THEN** the command says so and leaves its `sha` unchanged

#### Scenario: A linked preset is gone or invalid

- **WHEN** the latest commit no longer has a linked preset, or that preset or its preset collection is no longer valid
- **THEN** the command stops with an error that says what's wrong, and leaves `config.yaml` unchanged

#### Scenario: New version's lifecycle action clashes with the project's

- **WHEN** the latest commit's version of a linked preset and the project each define a lifecycle action named `verify-tests`
- **THEN** the command stops with an error that names the action and both files, and leaves `config.yaml` unchanged

#### Scenario: config.yaml changes during the update

- **WHEN** the `presets` list in `config.yaml` changes while the command downloads
- **THEN** the command stops with an error that says to run it again, and leaves `config.yaml` as it now is

#### Scenario: Repo isn't linked

- **WHEN** the user names a repo the project doesn't link
- **THEN** the command stops with an error that lists the linked repos

#### Scenario: OpenSpec is updated

- **WHEN** the user runs `openspec update`
- **THEN** linked presets stay at their pinned commits

### Requirement: Fix broken links

`openspec preset add` and `openspec preset update` SHALL run even when a linked preset collection isn't available or a linked preset isn't valid, as long as the command doesn't need it.

#### Scenario: Linked folder is missing

- **WHEN** `config.yaml` links `strict-tdd` from a folder that isn't on this machine, and the user runs `openspec preset add strict-tdd https://github.com/acme/presets`
- **THEN** the local link is replaced by a repo link

#### Scenario: Pinned commit is gone

- **WHEN** a linked repo no longer has its pinned commit, and the user runs `openspec preset update`
- **THEN** its `sha` moves to the latest commit, and the output says that it can't show what changed

#### Scenario: Pinned preset isn't valid

- **WHEN** a linked preset isn't valid at its pinned commit but is valid at the latest one, and the user runs `openspec preset update`
- **THEN** its `sha` moves to the latest commit

#### Scenario: Another preset collection isn't available

- **WHEN** the user updates one repo with `openspec preset update <repo>`, and a different linked preset collection isn't available
- **THEN** the repo is updated, and the other link stays as it is

#### Scenario: Repo can't be reached

- **WHEN** the user runs `openspec preset update`, and a repo it would update can't be reached
- **THEN** the command stops with an error that names the repo and the reason, and leaves `config.yaml` unchanged

### Requirement: Turn a project's setup into a preset

`openspec preset extract <preset> <path>` SHALL create the named preset in the local preset collection at `<path>`, creating the preset collection if needed. It moves `rules`, `operations`, `lifecycle` and the project's default schema there, and links the preset by path. `context` and the project's other schemas stay in the project.

#### Scenario: Extract a setup

- **WHEN** a project sets `schema: tdd`, `rules` and `lifecycle`, and the user runs `openspec preset extract strict-tdd ../presets`
- **THEN** `presets/strict-tdd.yaml` in that folder has `schema: tdd` and the project's `rules` and `lifecycle`
- **AND** `config.yaml` no longer has those settings, and links `strict-tdd` from `path: ../../presets`

#### Scenario: Default schema is the project's own

- **WHEN** the project's default schema is in its `openspec/schemas` folder
- **THEN** that schema's folder moves to the preset collection's `schemas` folder

#### Scenario: Default schema is built in

- **WHEN** the project's default schema is built in, such as `spec-driven` when `config.yaml` sets no schema and there's no other schema with that name
- **THEN** the preset sets that schema by name, and no schema folder is moved

#### Scenario: Default schema is in the user's machine-wide folder

- **WHEN** the project's default schema comes from the user's machine-wide schemas folder
- **THEN** it's copied to the preset collection, and stays in the machine-wide folder

#### Scenario: Project has other schemas

- **WHEN** the project also has a `docs` schema that isn't its default
- **THEN** `docs` stays in the project

#### Scenario: Preset or schema already exists

- **WHEN** the preset collection already has a preset with that name or a schema with the same name as the one the preset would use, or the project already links a preset with that name
- **THEN** the command stops with an error and changes nothing

#### Scenario: Project's settings aren't valid

- **WHEN** the project's `rules`, `operations` or `lifecycle` has a value that isn't valid
- **THEN** the command stops with an error that says what to fix, and changes nothing

#### Scenario: Other settings and comments

- **WHEN** the command edits `config.yaml` or a change's `.openspec.yaml`
- **THEN** a new `presets` list goes at the top of `config.yaml`, and other settings and comments stay as they were

#### Scenario: A step fails

- **WHEN** the command can't write one of the files, such as a change's `.openspec.yaml`
- **THEN** it puts back `config.yaml` and each change's `.openspec.yaml`, removes the preset and schema folder it created, and stops with an error that says nothing was changed
- **AND** presets and schemas that were already in the preset collection stay as they were

#### Scenario: A file can't be put back

- **WHEN** a step fails, and then one of the files can't be put back
- **THEN** the command still puts back the other files, but keeps the new preset and schema
- **AND** it stops with an error that says what it couldn't put back, and where the preset and schema are

#### Scenario: Next step

- **WHEN** the command finishes
- **THEN** it says the link works only on this machine, and how to link the preset by repo once the preset collection is pushed

### Requirement: Keep changes in progress working after extract

`openspec preset extract` SHALL save the new preset's name in each change in progress that uses the extracted schema and has no preset, in place of the change's schema. It leaves every other change as it is.

#### Scenario: Change uses the extracted schema

- **WHEN** the extracted schema is `tdd` and a change in progress uses `tdd`
- **THEN** that change now uses the new preset

#### Scenario: Change uses another schema

- **WHEN** the extracted schema is `tdd` and a change in progress uses `docs`
- **THEN** that change keeps using `docs`, without the new preset

#### Scenario: Changes that lose settings

- **WHEN** changes in progress don't get the new preset
- **THEN** the command warns that they no longer get the moved settings, and lists them
