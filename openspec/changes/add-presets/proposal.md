# Proposal

## Why

How a team works with OpenSpec lives in one repo's `openspec/config.yaml` and `openspec/schemas/`. Using the same setup in another repo means copying those files, and the copies drift apart (#2355, #2375).

Presets let a team, or the community, keep a setup in one git repo and use it from many projects (#2385).

## What Changes

### Presets and preset collections

- A **preset** is a YAML file in the same format as `config.yaml`. It must set `schema`, and can also set `context`, `rules`, `operations` and `lifecycle`. It can't set project-only fields such as `store`, `references` and `githubCopilot`, or link other presets. Setting any other field, or a value that isn't valid, is an error, so a mistake can't silently drop a team's rules.
- A **preset collection** is a git repo or local folder with presets in `presets/` and the schemas they use in `schemas/`.
- A preset's `schema` is the name of a schema in its preset collection, or of a built-in one such as `spec-driven`.
- A preset collection can redefine a built-in schema by using its name, and its presets then use that version. This also means that adding a built-in schema to OpenSpec never breaks a preset collection.

### Linking presets

A project lists the presets it uses in `config.yaml`:

```yaml
presets:
  - repo: https://github.com/acme/openspec-engineering
    sha: 3f9c2e1a7b5d4c0e9f8a1b2c3d4e5f6a7b8c9d0e
    use: [strict-tdd, lightweight-tdd]

  - path: /Users/you/presets/drafts   # a preset collection you're still writing
    use: [experimental]
```

- A preset collection linked with `repo` is pinned to a commit. One linked with `path` is read in place, so it works only on machines that have that folder. The path is absolute, or relative to the folder that holds `config.yaml`.
- A project can't link two presets with the same name.
- A project's `config.yaml` can't use a preset collection's schema directly. The only way to use one is through a preset that uses it.

### Which preset a change uses

- Each change uses at most one preset, chosen when the change is created and saved by name in its `.openspec.yaml`.
- The first preset listed is the default for new changes, even if `config.yaml` also sets `schema`. `openspec new change <name> --preset <preset>` picks another. Agents use the default unless the user names another.
- A change uses a preset's rules and other settings only if it uses that preset. It then gets the preset's schema, context, rules, operation guidance and lifecycle actions, plus the project's own settings. A change without a preset gets only the project's own.
- If a preset and the project each define a lifecycle action with the same name, changes using that preset stop with an error until one is renamed or removed. `preset add` and `preset update` refuse to create this clash.
- Linking a preset doesn't affect changes already in progress. Moving a preset collection to a newer commit does: changes using its presets move too.

### Installing presets

- `openspec preset add` downloads the preset collection before linking it. If it can't, it stops with an error and leaves `config.yaml` unchanged.
- When a project already links a preset collection that isn't on the machine, such as after a teammate pulls the project or in CI, the next `openspec` command downloads it. There is no separate install command. If it can't be downloaded, commands stop with a clear error until the link is fixed, even for changes that don't use that preset collection.
- `preset add` and `preset update` still run when a linked preset collection isn't available, so they can fix the link.
- Downloads go in OpenSpec's global data directory, one copy per commit. Nothing is copied into the project.
- Without internet access, a developer can link their own clone by replacing `repo` and `sha` with `path` in `config.yaml`.

### Commands

- `openspec preset add <preset...> <repo-or-path>` links presets. A repo is pinned to the latest commit on its default branch. If the preset collection is already linked, its commit stays the same. Adding a preset from a repo replaces a local link to a preset with the same name, and the command says what it replaced.
- `openspec preset update [<repo>]` moves one preset collection, or all of them, to the latest commit and prints what changed.
- `openspec preset extract <preset> <path>` turns the current project's setup into a preset in the local preset collection at `<path>`, and links it:
  - It moves `rules`, `operations`, `lifecycle` and the project's default schema. `context` and any other schemas stay in the project.
  - It updates changes in progress that use that schema, so they keep working from the preset. Other changes keep their schema but lose the moved settings, so the command lists them in a warning.

### Skills

- Skills that create changes pick the preset first, because it can supply context and actions that apply before the change exists.
- Explore reads the preset's context and rules as well as the project's.
- Bulk archive looks up the settings for each change. Today it reads one change's settings and uses them for the whole batch. It skips a change, and says why, if the change's preset isn't linked or has a lifecycle action that clashes with the project's.
- Archive stops if a change's preset can't be loaded.

### Not included

- Presets without a schema, such as a set of security rules to add to any change.
- Using more than one preset on a change.
- Defining more than one set of rules or other settings in the project itself, such as strict rules for features and lighter ones for fixes. That takes a preset collection.

## Capabilities

### New Capabilities

- `presets`: what a preset contains, how a project links presets, which one a change uses, and how its settings combine with the project's.
- `preset-collections`: what a preset collection contains, how the schemas in it are used, and how moving it to another commit affects changes in progress.
- `preset-installation`: how linked preset collections are downloaded, pinned and stored on each machine.
- `cli-preset`: the `openspec preset add`, `update` and `extract` commands.

### Modified Capabilities

- `schema-resolution`: a new change defaults to the first linked preset, and a change's schema can come from its preset.
- `lifecycle-actions`: actions can come from a change's preset as well as the project, with an error when both define the same one. Skills that create changes pick the preset first.
- `cli-artifact-workflow`: creating a change and reading its instructions take presets into account.
- `context-injection`: a change's context can come from its preset as well as the project.
- `rules-injection`: a change's rules can come from its preset as well as the project.
- `operation-guidance`: a change's guidance can come from its preset as well as the project.
- `cli-archive-instructions`: archive inputs include those from the change's preset.
- `opsx-propose-skill`: picks the preset before loading create inputs.
- `opsx-new-skill`: picks the preset before loading create inputs.
- `opsx-archive-skill`: stops if the change's preset can't be loaded.
- `opsx-bulk-archive-skill`: loads archive inputs for each change in the batch, and skips changes whose preset can't be used.

## Impact

- **Projects without presets:** no change, beyond bulk archive reading settings for each change.
- **CLI:** config loading, schema resolution, lifecycle actions, instructions, `new change`, and the new `preset` commands. Commands in a project that links a preset collection from a git repo can now need network access and Git.
- **CI and cloud agents:** they download preset collections too, so they need access to any private ones.
- **Older CLIs:** everyone must update OpenSpec before working in a project that links presets, including in CI. Older versions ignore `presets:` without a warning. On a change that uses a preset, `openspec status` and most instructions stop with an error, but `openspec validate` and `openspec archive` carry on without the preset, warning only about an unrecognized key.
- **Docs:** pages that say OpenSpec never clones anything on its own need updating, including `docs/stores-beta/user-guide.md` and `docs/cli.md`.
- **Naming:** the argument in `openspec config profile [preset]` is renamed, so "preset" means one thing.
