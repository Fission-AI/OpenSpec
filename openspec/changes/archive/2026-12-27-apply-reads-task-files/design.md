# Design

## Context

See proposal.md for the motivation. Three facts shape the approach:

- Skills are saved in the project (`.agents/skills/`) and the CLI is installed per machine, so a project's skills and a teammate's CLI can be different versions in either direction.
- The released Verify skill treats an empty `tasks` list as "Task Completion not verified", and `docs/agent-contract.md` section 4.6 documents `tasks` as part of the reply.
- `contextFiles` is keyed by artifact ID. For a custom schema it does not say which artifact holds the tasks, so the agent cannot always find the task files from it.

This work goes inside pull request #2485 (branch `simplify-apply`), whose Apply skill already rereads once at the end.

## Goals / Non-Goals

**Goals:**

- The Apply and Verify skills work from the task files and the CLI's counts, not from the parsed list.
- Nothing breaks for skills and scripts written against earlier releases.

**Non-Goals:**

- Removing `tasks` from the reply. That is a separate change in the next major version.
- A CLI command that ticks tasks (#805).
- Changing the human-readable output of `openspec instructions apply`, the progress counts or the `state` values.
- Changing the text of the retired `/opsx:*` command files. OpenSpec 2.0 and later no longer install them; their text is kept only so `openspec update` can recognise old generated files.

## Decisions

### Name the new field `trackingFiles`

It sits beside `taskTrackingConfigured` and `unavailableTrackingFiles` in the same reply and follows the schema's own word, `apply.tracks`.

- **Alternative: `taskFiles`.** Shorter, but a second vocabulary next to the two existing fields.
- **Alternative: a marker inside `contextFiles`.** It would change the shape of a field that every skill reads.

### List every existing tracked file, readable or not

`trackingFiles` lists every task file of the change, so the field always answers the same question. `progress` is still counted only from the files that could be read, and an unreadable file also appears in `unavailableTrackingFiles` with its reason. Leaving it out would make a change look as if it had fewer task files than it has.

The paths come from the same resolution the CLI already uses for `apply.tracks`, so they are absolute and in the platform's own form. No new path handling is added.

### Say the list is going away in the docs and release notes only

`docs/agent-contract.md` and the changeset mark `tasks` as deprecated. The CLI prints no warning and adds no deprecation field.

- **Alternative: a warning on stderr.** Every Apply and Verify run would print it, including runs of older skills that can do nothing about it, and agents read stderr.
- **Alternative: a `deprecated` field in the reply.** More reply text on every call, for something a release note says once.

### The skills do not mention the parsed list, and carry no fallback for older CLIs

The new skill text names `trackingFiles` and `progress` only. With an older CLI the reply has no `trackingFiles`; the agent still gets the task files under `contextFiles` and the old `tasks` list, and can work from those unprompted. A fallback sentence would keep the old instructions alive in every run for a rare case.

### Verify takes descriptions from the files and counts from `progress`

Verify reads each file in `trackingFiles` for the task text and its tick, and reports totals from `progress`, which stays the single count that `openspec list` and archive agree with. The existing rules for `taskTrackingConfigured: false` and for `unavailableTrackingFiles` are kept.

### Keep one reread, at the end

Settled in the exploration: the CLI's count decides whether the change is complete, and the agent's own count can differ (a task added during the run, a checkbox with no description, an unreadable file). Completion lifecycle actions run on that decision and may not be undoable.

### Evaluate before merging

Run in `openspec-evals`, `main` against the branch, on Claude Code and Codex:

- the five existing Apply scenarios;
- a new scenario with about 24 tasks in one file, reporting apply instructions read, input tokens, cache-read tokens and cost per run;
- the custom schema scenario with two task files, checked for correct ticks before and after.

The Verify skill has no evaluation scenario yet. It gets three single sessions, each read by hand: a finished change, a change with one unticked task, and a change with two task files where the unticked task is in the second file.

## Risks / Trade-offs

- **The reply is slightly larger until the major version** → accepted; the skills stop relying on the list now, and the size drops when `tasks` is removed.
- **The agent ticks a checkbox in a file that is not a task file** (a checklist in a design document) → `trackingFiles` names the task files, and the final reread shows a count that does not match.
- **New skills with an older CLI** → see the fallback decision; covered by one manual session against the previous release.
- **The agent's reading of a task file differs from the CLI's parser** → counts always come from `progress`; Verify reports the CLI's numbers.
- **The deprecated field is never removed** → the removal is written down as a follow-up below and in the agent contract.

## Migration Plan

1. This release: add `trackingFiles`, ship the new skill text, mark `tasks` deprecated. Users run `openspec update` to get the skills; nothing breaks if they do not.
2. Next major version, as its own change: remove `tasks`, `sourcePath` and `line` from the reply. Tracked in issue #2487.

Rollback is a revert of the pull request; no stored data changes.
