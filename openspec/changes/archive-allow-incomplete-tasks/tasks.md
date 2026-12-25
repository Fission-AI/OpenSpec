# Tasks

## 1. CLI Option and Completion Metadata

- [ ] 1.1 Register `--allow-incomplete-tasks` on the `archive` command in `src/cli/index.ts` (`ArchiveOptions.allowIncompleteTasks`) and in `src/core/completions/command-registry.ts`, then verify `openspec archive --help` and `test/core/completions/command-registry.test.ts` + `test/cli-e2e/startup-modules.test.ts` pass with zero extra startup modules.

## 2. Incomplete-Task Gate, Refusal Guidance, and JSON Warnings

- [ ] 2.1 Update the `incompleteTasks > 0` gate in `src/core/archive.ts` so `--yes` never bypasses incomplete tasks, `--allow-incomplete-tasks` explicitly overrides the gate (printing a warning in text mode and appending a warning to `archive.warnings` in `--json` mode), and interactive runs without either flag keep prompting with default No; verify with unit tests in `test/core/archive.test.ts` covering text, `--yes`, `--json`, and `--allow-incomplete-tasks` combinations.
- [ ] 2.2 Update `archive_tasks_incomplete` refusal messages, `rerunFlags()`, and the two JSON confirmation refusal paths (`--no-validate` and spec-update confirmations) in `src/core/archive.ts` so incomplete-task refusals instruct callers to complete tasks first and name `--allow-incomplete-tasks` without suggesting `--yes` or printing a pasteable override command, while both text and JSON confirmation refusals preserve caller flags (including `--skip-specs` and `--allow-incomplete-tasks` only when already passed); update and add regression tests in `test/core/archive.test.ts`, `test/commands/store-root-selection.test.ts`, `test/cli-e2e/basic.test.ts`, and `test/utils/task-progress.list-markers.test.ts` (keeping `describeChangeName()` sanitization covered on `archive_tasks_incomplete`, tracked-tasks glob behavior intact, and confirmation rerun quoting/flag preservation covered on both text and JSON confirmation refusals) and verify all affected test suites pass.

## 3. Documentation and Generated Guidance

- [ ] 3.1 Update `docs/cli.md`, `docs/troubleshooting.md`, and `src/core/github-copilot/cloud-agent.ts` to document `--allow-incomplete-tasks`, clarify that `--yes` only skips confirmation prompts, and align Copilot cloud-agent archive guidance; verify any Copilot/doc tests pass and command examples match `openspec archive --help`.
- [ ] 3.2 Add a changeset entry documenting the breaking change to `openspec archive --yes` and the new `--allow-incomplete-tasks` flag, verifying it parses cleanly.

## 4. Verification

- [ ] 4.1 Run the full CI verification suite (`pnpm build`, `pnpm test`, `pnpm exec tsc --noEmit`, `pnpm lint`) and confirm cross-platform test expectations (including Windows-skipped POSIX filename checks) remain green.
