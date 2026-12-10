# Tasks

Each group can be merged on its own, in this order. Release them together, because until all are done, a change can miss some of its preset's settings.

## 1. Link presets from local folders

- [x] 1.1 Add a strict reader for the `presets` list in `config.yaml`, in a new `src/core/presets/` folder. Verify: unit tests cover every scenario in "Link presets from a project" and "Read presets from the selected OpenSpec root", including Windows paths, which the tests run on every platform.
- [x] 1.2 Add a reader for preset files, by splitting the field parsing out of `readProjectConfig` so that it takes a file path. Verify: unit tests cover "Define a preset", "Define a preset collection" and names whose capital letters don't match, and the existing `project-config` tests pass unchanged.
- [x] 1.3 Check linked presets in `resolveRootForCommand` and `openspec archive`, and give every preset error a JSON `code` that starts with `preset_`. Until group 4 is done, a `repo` entry stops with an error that says it isn't supported yet. Verify: CLI tests show that a bad link stops `openspec status --json` with that kind of code, and that `init`, `update` and `doctor` still run.
- [x] 1.4 Add a Presets page at `docs-lab/customize/presets.md` that says what presets are, how to link a local folder, and that everyone must update OpenSpec first. Add `presets` to `docs-lab/reference/configuration/config-yaml.md`, and list the page in `website/docs.sync.config.mjs`, `docs-lab/README.md` and `docs-lab/message-map.md`. Verify: a new `test/presets-docs-claims.test.ts` runs the page's examples against the CLI, and passes in the CI docs job.

## 2. Use a preset's schema in a change

- [x] 2.1 Accept `preset` in place of `schema` in a change's `.openspec.yaml`. Verify: unit tests show that either one is valid and having neither is an error, and CLI tests show that a change whose preset isn't linked gets an error but still appears in `openspec list`.
- [x] 2.2 Find a preset's schema in its own preset collection, then among the built-in ones. Verify: tests cover every scenario in "Choose a preset's schema" and "Reach a preset collection's schemas only through presets".
- [x] 2.3 Identify a change's schema by name and folder everywhere a change's schema or templates are loaded, and key the cache in `task-progress.ts` by folder. Verify: a CLI test with two changes that use different schemas named `tdd` gets the right one for each from `status`, `instructions`, `list` and `validate`, and the existing tests pass unchanged.
- [x] 2.4 Make `openspec new change` use the default preset, add `--preset`, and save the preset's name in place of a schema. Verify: CLI tests cover "Choose a preset for a new change", "Use one preset per change" and the changed `schema-resolution` scenarios, and shell completion offers `--preset`.
- [x] 2.5 Show a change's preset in `openspec new change`, `status` and `instructions`. Verify: CLI tests cover "Show which preset a change uses", in text and JSON.
- [x] 2.6 Explain on the Presets page how to choose a preset for a change, and add `--preset` and the new output to `docs-lab/reference/cli.md`. Verify: the docs tests pass.

## 3. Combine a preset's settings with the project's

- [x] 3.1 Combine the preset's context, rules and operation guidance with the project's, for artifact, apply and archive instructions. Verify: tests cover the new scenarios in `context-injection`, `operation-guidance` and `cli-archive-instructions`, and "Include rules from a change's preset".
- [x] 3.2 Check artifact IDs in rules against the schemas of linked presets. Verify: tests cover "Check artifact IDs in rules when presets are linked".
- [x] 3.3 Combine lifecycle actions, and report actions with the same name as an error. Verify: tests cover "Include lifecycle actions from a change's preset" and "Stop when a preset and the project have an action with the same name", including `openspec validate --all`.
- [x] 3.4 Group `openspec lifecycle actions` by preset. Verify: CLI tests cover "List lifecycle actions by preset", in text and JSON, and show that a clash still exits zero.
- [x] 3.5 Add presets, `--preset` and `--schema` to `openspec instructions create`. Verify: CLI tests cover "Choose a preset for Create inputs", and a schema with an artifact named `create` still works with `--change`.
- [x] 3.6 Explain on the Presets page how settings combine, and update the lifecycle actions page and `docs-lab/reference/cli.md`. Verify: the docs tests pass.

## 4. Download preset collections from git repos

- [x] 4.1 Add `src/core/presets/git.ts`, which checks repo URLs and runs the user's Git without prompts, hooks, submodules or LFS, and with a time limit. Verify: unit tests cover "Accept only safe repository URLs", and check the options and environment passed to Git.
- [x] 4.2 Download one commit into the global data directory, using a temporary folder that's renamed into place. Verify: tests that use a local git repo, so they never go online, cover "Keep downloads outside the project" and "Use only complete downloads", along with CRLF line endings, long paths and retrying a failed rename.
- [x] 4.3 Download missing preset collections before a command starts, in place of the error from 1.3. Verify: CLI tests cover "Download linked preset collections automatically" and "Stop when a preset collection isn't available" (its `preset add` and `preset update` exceptions come in group 5), and show that changing `sha` moves changes in progress.
- [x] 4.4 Explain on the Presets page how to link a repo, give CI access to a private preset collection, and work offline or in a sandbox, and say to read a preset before linking it. Correct the pages that say OpenSpec never clones anything: `docs/cli.md`, `docs/team-workflow.md`, `docs/stores-beta/user-guide.md`, `docs-lab/multi-repo/stores.md` and `docs-lab/README.md`. Verify: the docs tests pass, and a search for "never clones" and "never touches git" finds nothing that's now wrong.

## 5. Add the preset commands

- [x] 5.1 Add `openspec preset add`, with shell completion, for linking presets from a repo or folder. Verify: CLI tests cover "Link presets with a command", including a Windows folder path.
- [x] 5.2 Handle presets that are already linked in `preset add`, and let it run when another link is broken. Verify: CLI tests cover "Refuse to link a second preset with the same name", "Replace a local link with a repo link" and the `preset add` scenario in "Fix broken links".
- [x] 5.3 Add `openspec preset update`. Verify: CLI tests cover "Move presets to the latest version" and the rest of "Fix broken links".
- [x] 5.4 Add `openspec preset extract`, which creates the preset and links it. Verify: CLI tests cover "Turn a project's setup into a preset", and show that nothing is lost if it's interrupted at any step.
- [x] 5.5 Make `preset extract` update changes in progress. Verify: CLI tests cover "Keep changes in progress working after extract", including a change with no `.openspec.yaml`.
- [x] 5.6 Rename the argument in `openspec config profile [preset]` to `[name]`, in the command, its messages, shell completion and docs. Verify: the `config-profile` tests pass, and the command's help doesn't say "preset".
- [x] 5.7 Document the three commands in `docs-lab/reference/cli.md`, and use them on the Presets page, along with how to stop using presets. Verify: the docs tests pass.

## 6. Update the skills

- [x] 6.1 Add the step that chooses a preset to `create-checkpoint.ts`, for New, Propose, Fast-forward, Explore and Onboard. Verify: template tests find it in all five, as both skills and commands.
- [x] 6.2 Make Explore get context and rules from the CLI instead of `config.yaml`. Verify: template tests check the commands it runs, with and without a change.
- [x] 6.3 Make Archive stop on a `preset_` error, and still continue when an older CLI doesn't have the command. Verify: template tests cover both cases.
- [x] 6.4 Make Bulk archive read inputs for each change, and skip changes with a `preset_` error or a `lifecycleError`. Verify: template tests cover every scenario in the `opsx-bulk-archive-skill` spec.
- [x] 6.5 Regenerate `skills/` with `pnpm generate:skills`, and the parity hashes with `pnpm regen:parity-hashes`. Verify: the parity tests pass.
- [x] 6.6 Update `docs-lab/reference/skills.md` and `docs-lab/guides/explore.md` where they describe these skills. Verify: the docs tests pass.

## 7. Final checks

- [x] 7.1 Add an end-to-end test that runs `preset add`, creates a change, reads its instructions, moves the preset collection with `preset update`, and archives the change. Verify: it passes without going online.
- [x] 7.2 Run `pnpm lint`, `pnpm test` and `openspec validate add-presets --strict`. Verify: all pass, and tests for projects without presets needed no changes, apart from skill text and the renamed argument.
- [ ] 7.3 Push the branch and check CI on Windows, macOS and Linux. Verify: every test job passes, including `windows-pwsh`.

## Workflow follow-up

- Add a changeset if a maintainer asks for one.
- Archive the change once it's merged.
