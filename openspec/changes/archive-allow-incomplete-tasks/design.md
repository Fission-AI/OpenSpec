# Design

## Context

See `proposal.md` for motivation and `specs/cli-archive/spec.md` for required behavior. Today `src/core/archive.ts` handles the incomplete-task check with `if (!options.yes)` — the same condition used for confirmation prompts (`--no-validate`, spec updates, and interactive change selection) — builds non-interactive text refusal hints through a shared `rerunFlags()` helper that unconditionally appends `--yes`, and emits hardcoded `--yes` commands in the two JSON confirmation refusals (`--no-validate` at `L1586-L1592` and spec updates at `L1776-L1782`). Under `--json`, `ArchiveCommand.execute` emits `{ archive: result, root }` on success (carrying non-blocking warnings in `result.warnings`) and `{ archive: null, root, status: [diagnostic] }` on failure.

## Goals / Non-Goals

**Goals:**

- Separate confirmation-prompt skipping (`--yes`) from overriding incomplete tasks (`--allow-incomplete-tasks`) without altering how `--yes` works on confirmation prompts.
- Preserve the existing `archive_tasks_incomplete` diagnostic code and `describeChangeName()` control-character sanitization.
- Keep CLI startup module loading unchanged (no new imports in `src/cli/index.ts`).

**Non-Goals:**

- Adding recorded verification or test-evidence gates to archive (#1652).
- Changing how tracked task files are discovered or parsed (`getTaskProgressForChange`).
- Changing the interactive agent skills (`openspec-archive-change`, `openspec-bulk-archive-change`).

## Decisions

### Separate `--yes` from `--allow-incomplete-tasks` immediately

When `incompleteTasks > 0`, the gate checks `options.allowIncompleteTasks` first rather than `options.yes`:

| Mode / Flags | Behavior when `incompleteTasks > 0` |
|---|---|
| Text, neither `--yes` nor `--allow-incomplete-tasks` (interactive TTY) | Warn and prompt `Continue?` (default No), unchanged |
| Text, neither `--yes` nor `--allow-incomplete-tasks` (stdin unanswerable) | Throw `archive_tasks_incomplete` naming `--allow-incomplete-tasks` (no pasteable command) |
| Text with `--yes`, without `--allow-incomplete-tasks` | Throw `archive_tasks_incomplete` immediately (no prompt, no pasteable command) |
| `--json` (with or without `--yes`), without `--allow-incomplete-tasks` | Throw `archive_tasks_incomplete` immediately (no pasteable command) |
| Text with `--allow-incomplete-tasks` | Print warning naming `--allow-incomplete-tasks` and continue to remaining steps |
| `--json` with `--allow-incomplete-tasks` | Record warning in `archive.warnings` and continue to remaining steps |

*Alternative: warn for one release when `--yes` bypasses incomplete tasks.* Rejected because a warning-only release keeps archiving unfinished changes and merging their delta specs into `openspec/specs/`. Stopping before any filesystem mutation with a message naming `--allow-incomplete-tasks` is safe and gives scripts a clear, immediate signal.

### Keep refusal fix text non-pasteable and scope `rerunFlags` to confirmations

`archive_tasks_incomplete` must not call `rerunCommand()` or print a ready-to-paste `openspec archive ... --allow-incomplete-tasks` line, because coding agents routinely execute suggested `Fix:` commands verbatim. Instead, its `fix` field states to complete the tasks first and names `--allow-incomplete-tasks` as the explicit override (e.g., `Complete the tasks first, or pass --allow-incomplete-tasks to archive anyway.`).

`rerunFlags(options)` remains the shared helper for confirmation prompts (`--no-validate`, spec updates, and interactive change selection), and the two JSON confirmation refusal paths (`--no-validate` at `L1586-L1592` and spec updates at `L1776-L1782`, which currently hardcode rerun strings) must likewise carry the caller's existing flags (including `--skip-specs` and `--no-validate` as applicable, plus `--allow-incomplete-tasks` only when `options.allowIncompleteTasks` is already set). That way a caller who deliberately passed `--allow-incomplete-tasks` without `--yes` keeps that flag when prompted to add `--yes` for a confirmation, while a caller who never passed it never sees it added.

### Emit the JSON override warning through `archive.warnings`

On `main`, JSON success payloads use `{ archive: { ..., warnings? }, root }` (already aggregating `specWarnings` and `unknownMetadataWarning`), whereas `status` appears only on failure payloads (`archive: null`). Appending the incomplete-task override notice to `archive.warnings` reuses the existing JSON contract without adding a new top-level field.

### Preserve refusal test coverage across confirmation and incomplete-task paths

Existing unit tests in `test/core/archive.test.ts` use incomplete tasks to exercise both `describeChangeName()` sanitization and `rerunCommand()` shell-quoting / flag composition. When `archive_tasks_incomplete` stops emitting a pasteable rerun command, tests covering `rerunCommand()` quoting and flag composition should target a confirmation prompt (such as spec-update or `--no-validate` confirmation), while `describeChangeName()` control-character sanitization stays verified directly on `archive_tasks_incomplete`.

### Platform considerations

No new file-path resolution or platform-specific behavior is introduced. Existing cross-platform path handling and POSIX-only control-character filename tests remain unchanged.

## Risks / Trade-offs

- **Existing scripts passing `--yes` on unfinished changes break immediately** → Failure happens before any spec write or directory move, exits `1` with stable code `archive_tasks_incomplete`, and names `--allow-incomplete-tasks` so intentional callers can opt in explicitly.
- **Agents might still read `--allow-incomplete-tasks` from refusal text and pass it** → Omitting a pasteable command and leading with completing the tasks reduces mechanical rerun-from-`Fix:` bypasses while keeping the flag discoverable for legitimate partial-archive workflows.

## Migration Plan

Document the breaking change to `openspec archive --yes` in a changeset entry during implementation, update `docs/cli.md`, `docs/troubleshooting.md`, and generated Copilot cloud-agent guidance (`src/core/github-copilot/cloud-agent.ts`), and keep the change reversible by toggling only the `archive` option and gate logic.
