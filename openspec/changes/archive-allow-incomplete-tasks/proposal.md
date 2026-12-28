# Separate `--yes` from the archive incomplete-task gate

## Why

`-y, --yes` is documented as skipping confirmation prompts for non-interactive runs, but `openspec archive <change> --yes` also bypasses the incomplete-task gate — printing only a warning in text mode and succeeding silently under `--json`. Worse, when `openspec archive` refuses because tasks remain unchecked, its fix text instructs callers to rerun with `--yes`, causing coding agents and CI jobs that follow the hint to archive unfinished work and merge its delta specs into `openspec/specs/` (#2006).

## What Changes

- **BREAKING**: Stop allowing `-y, --yes` to bypass the incomplete-task check in `openspec archive` (in both text and `--json` modes). When tracked tasks remain unchecked and no explicit override is given, archive refuses before modifying any specs or archive files.
- Add an explicit `--allow-incomplete-tasks` option to `openspec archive` (and its shell completion metadata) for callers that intentionally archive a change with unchecked tasks.
- Change the `archive_tasks_incomplete` refusal guidance in both text and `--json` modes to instruct callers to complete the remaining tasks first and name `--allow-incomplete-tasks` as the explicit override, without suggesting `--yes` or printing a ready-to-paste override command.
- Keep `-y, --yes` scoped to confirmation prompts (spec updates, `--no-validate`, and non-interactive change selection), and include `--allow-incomplete-tasks` in shared confirmation rerun hints only when the caller already passed it.
- Surface an incomplete-task warning in `archive.warnings` under `--json` (and print a warning naming `--allow-incomplete-tasks` in text mode) when archiving proceeds via `--allow-incomplete-tasks`.
- Preserve interactive terminal prompting when neither `--yes` nor `--allow-incomplete-tasks` is passed: display the incomplete-task warning and ask for confirmation defaulting to No.
- Update CLI documentation (`docs/cli.md`, `docs/troubleshooting.md`) and generated GitHub Copilot cloud-agent guidance to reflect the separated flags.

Out of scope: requiring recorded verification evidence before archive (#1652), changing how tracked task files are discovered, or modifying interactive archive skills.

## Capabilities

### New Capabilities

### Modified Capabilities

- `cli-archive`: separate confirmation prompts (`--yes`) from the explicit incomplete-task override (`--allow-incomplete-tasks`), update incomplete-task refusal and confirmation-rerun behavior, and record an archive warning in JSON output when incomplete tasks are overridden.

## Impact

- **Affected specs:** `cli-archive`
- **Affected code:** `src/cli/index.ts`, `src/core/archive.ts`, `src/core/completions/command-registry.ts`, `src/core/github-copilot/cloud-agent.ts`
- **Affected docs:** `docs/cli.md`, `docs/troubleshooting.md`
- **Automation compatibility:** Scripts and CI workflows that currently pass `--yes` to archive changes with unchecked tasks will stop with exit code `1` (`archive_tasks_incomplete`) before changing any files, with an error naming `--allow-incomplete-tasks`. This takes effect immediately rather than after a warning-only release so unfinished changes stop merging into main specs.
