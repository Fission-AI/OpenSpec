# Design

## Context

See `proposal.md` for why, and `specs/` for the required behavior. Four things about today's code shape the approach:

- **Reading config and schemas is synchronous and offline.** `readProjectConfig` and `resolveSchema` are called from many places, including for every change in `openspec list`.
- **A schema is identified by name.** Code passes `schemaName` around and looks the folder up again each time. With presets, a name isn't enough, because two changes in one project can use different schemas that are both named `tdd`. One change's schema might come from a preset collection, and the other's from a second preset collection or the project's own `openspec/schemas/`.
- **Settings belong to the project.** `context`, `rules` and `operations` come from `readProjectConfig`, and `lifecycle` from a separate, stricter reader in `lifecycle.ts`. Neither knows about changes.
- **OpenSpec doesn't use the network for project commands.** `store/git.ts` says nothing in it clones, pulls or syncs.

#1444, an earlier pull request for shared schemas, was parked partly because it changed the code path for every user, including those with no shared schemas.

## Goals / Non-Goals

**Goals:**

- Projects that don't link presets run the same code as today.
- Going online happens in one place, so it's easy to review and change.

**Non-Goals:**

- Sharing code with stores. A store is a working checkout that people edit, and a downloaded preset collection is a read-only copy.
- Removing old downloads. They're small, and deleting the `presets` data folder is safe.

## Decisions

### Download once, before the command starts

```text
resolve the OpenSpec root             as today
        |
        v
install missing preset collections    goes online only if a commit is missing
        |
        v
run the command                       synchronous and offline, as today
```

`resolveRootForCommand` is where almost every project command finds its root, so it installs presets there. `openspec archive` resolves its root separately, so it calls the same step. `openspec doctor`, `preset add` and `preset update` opt out. The last two can fix a broken link, so they download only what they need. Commands that never resolve a root this way, such as `init`, `update` and shell completion, need no change.

If a linked preset collection isn't available, or a linked preset isn't valid, every command that installs presets stops, even for a change that doesn't use it. That includes `openspec list`, so bulk archive stops before it starts. It skips a single change only for a problem with that change alone: its preset isn't linked, or has a clashing lifecycle action.

*Alternative: stop only for changes that use that preset.* Then a broken link could go unnoticed until someone worked on one of those changes, and every command that reads several changes would have to handle it. The error already says how to fix the link.

*Alternative: download when a preset is first read.* That would make every schema and config read asynchronous, and commands could go online partway through.

### Save only the preset's name in a change

A change with a preset has `preset: strict-tdd` in `.openspec.yaml` and no `schema`. The metadata check changes from "`schema` is required" to "`schema` or `preset` is required".

This way the two can't disagree after a preset collection is updated. It also makes older CLIs stop in most places: in 2.3.0, `status` and the instructions for artifacts and Apply fail with "Invalid metadata" when `schema` is missing. `archive`, and `validate` without `--strict`, only warn and carry on without the preset, which is why everyone must update first.

### Identify a change's schema by its folder

A new function returns a change's schema as a name and a folder. Code that loads a change's schema or templates uses that instead of looking the name up again: `instruction-loader.ts`, `instructions.ts`, `task-progress.ts`, `nested-change.ts`, `validator.ts` and `change-metadata.ts`.

For a change without a preset, the function calls today's lookup, so the result is the same. The cache in `task-progress.ts` is keyed by schema name, so it changes to the folder.

A preset's schema name is looked up in its own preset collection first, then among the built-in schemas, and nowhere else. Looking there first means a new built-in schema can't break a preset collection that already uses its name. Today's lookup never sees preset collections, so `config.yaml` and `--schema` can't reach their schemas.

*Alternative: add preset collections' schemas to today's lookup.* Schemas with the same name would clash, and `config.yaml` could use those schemas directly, which the spec rules out.

### Combine settings into one config

A new function takes a project and a change's preset and returns a `ProjectConfig` with both sets of `context`, `rules` and `operations`. Code that takes a `ProjectConfig` today keeps working.

Presets use the same field parsing as `config.yaml`, split out of `readProjectConfig` to take a file path. The lifecycle reader is split the same way. It reads both files, reports an action defined in both as invalid config, and otherwise joins the two lists.

### Be strict about what's linked

`readProjectConfig` ignores fields it can't understand, with a warning. `presets` gets its own strict reader instead, like `lifecycle`. Ignoring a bad entry would drop a team's rules from every change. For the same reason, it's an error if a preset sets a field it can't, or an invalid `context`, `rules` or `operations` value. The same parsing leaves out an invalid value in `config.yaml` with a warning.

The reader compares preset names with the exact file names in the preset collection's `presets` folder. macOS and Windows ignore case, so otherwise a name could work there and fail on Linux.

### Store each commit as a plain folder

Preset collections go in `<global data directory>/presets/<repo name>-<hash of URL>/<sha>/`. OpenSpec fetches the one commit and removes the `.git` folder.

- **Complete downloads:** each download goes to a temporary folder and is renamed into place. If another command got there first, the copy is discarded. No lock is needed.
- **Showing what changed:** `preset update` runs `git diff --no-index` on the old and new folders, so it needs no history.
- **Hosts that refuse to fetch one commit:** OpenSpec clones the repo and checks the commit out.

*Alternative: keep one clone and check out commits from it.* Two projects pinning different commits would fight over the same files.

### Run Git without prompts or surprises

A new `presets/git.ts` runs the user's own Git, so existing credentials work. Every call:

- turns off prompts, using `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never` and SSH `BatchMode`, keeping any `GIT_SSH_COMMAND` the user has set
- turns off askpass programs, because Git can't tell which ones would prompt; credential helpers and SSH keys still work
- allows only HTTPS and SSH, by setting `GIT_ALLOW_PROTOCOL`, so redirects can't get around the check
- turns off hooks, submodules and Git LFS downloads
- drops inherited variables such as `GIT_DIR`, using the existing `envWithoutGitRepoLocation`
- has a time limit

`repo` values are checked before Git runs. An HTTPS URL can't contain a username or password, because tokens can appear as either.

### Copy before deleting in `extract`, and undo if a step fails

`extract` checks everything first. Then it copies the schema, writes the preset, edits `config.yaml`, updates the changes in progress, and removes the project's copy of the schema last.

Each step can undo itself. If a step fails, for example because a change's `.openspec.yaml` can't be written, `extract` undoes the steps in reverse order and says that nothing was changed:

- It restores `config.yaml` and each `.openspec.yaml` from the text it read before editing them, and deletes any it created.
- It deletes the preset file and schema folder it created, and any folders it created for them that are now empty. `extract` refuses to start if that preset or schema folder already exists, so it never deletes one that was there before. Other presets and schemas in the preset collection stay as they were.
- If it already removed the project's copy of the schema, it copies it back from the preset collection.

If one of these fails, it still puts back the other files, but keeps the new preset and schema, which might be the only copies of what moved. The error says what it couldn't put back, and where the copies are.

Undo doesn't cover OpenSpec being killed partway, which leaves no chance to run it. No file is lost, because nothing is deleted until it's in its new place. But running `extract` again stops, because the new preset or schema is already there. The user recovers by hand, depending on whether `config.yaml` links the preset yet:

- **If it doesn't,** nothing in the project has changed. They delete the new preset and schema.
- **If it does,** they finish the steps. Each change that uses the extracted schema, and has no preset, gets `preset` in place of `schema`, or a new `.openspec.yaml` if it has none. Then they delete the project's copy of the schema, if it had one.

*Alternative: let a second run continue the first.* It would have to guess which files the first run made and which changes it meant to switch. The steps are a few local writes, so being killed between them is rare.

It edits `config.yaml` and `.openspec.yaml` by replacing only the text of the settings that change, so everything else stays exactly as written. `writeChangeMetadata` isn't suitable, because it drops fields it doesn't know. A change with no `.openspec.yaml` gets one, because its schema came from the `schema` line that `extract` removes.

### Leave the workflow skills as they are

The CLI applies presets itself. `openspec new change` uses the default preset, the instructions the skills read include the change's preset, and every command stops if a linked preset can't be used. So only the `openspec` skill changes, to mention presets and where to find the commands.

A preset error has a `code` that starts with `preset_` in JSON output, so a caller can tell it from other errors.

### Parse `preset add` arguments by hand

Commander allows only the last argument to repeat, but `preset add <preset...> <repo-or-path>` repeats the first. The command takes one repeating argument, treats the last value as the repo or path, and sets its own usage text.

## Platform notes

- **Data directory:** the existing `getGlobalDataDir` handles macOS, Linux and Windows.
- **Line endings:** downloads set `core.autocrlf=false`, so every machine gets identical files.
- **Long paths on Windows:** downloads set `core.longpaths=true`.
- **Renames on Windows:** antivirus software can briefly lock new files, so the rename into place is retried.

## Risks / Trade-offs

- **Agents in a sandbox may not be able to go online or write to the data directory** → The error says what to run in a normal terminal.
- **One preset collection that isn't available stops work on every change** → The error names it and says how to fix the link, and `preset add` and `preset update` still run.
- **A private preset collection can block CI** → The error names the preset collection and the reason, and the docs explain how to give CI access.
- **An update can disrupt changes in progress** → `preset update` prints what changed, and the new `sha` goes through code review.
- **The workflow skills don't know about presets** → An agent uses the default preset unless the user asks for the `--preset` flag. Explore reads context and rules from `config.yaml` only, without the preset's. Bulk archive reads one change's inputs for the whole batch, so in a batch that mixes presets, it uses that change's preset's context and lifecycle actions for every change.
- **A shared preset can include `auto` actions, which agents run without asking** → The pinned commit can't change without an edit to `config.yaml`. The docs will say to read a preset before linking it.
- **Open pull requests #2366 to #2369 also change root selection** → Whichever merges second will need a small rebase.

## Migration Plan

Nothing changes for a project until it links a preset. The work can merge in this order:

1. Presets from local folders: linking, choosing and combining. This needs no network.
2. Downloading preset collections from git repos.
3. The `preset add`, `update` and `extract` commands.
4. Docs, and a mention in the `openspec` skill.

To stop using presets, a team replaces `preset` with `schema` in each change in progress and removes `presets` from `config.yaml`. If the schema was in a preset collection, they copy it back into `openspec/schemas/` first.
