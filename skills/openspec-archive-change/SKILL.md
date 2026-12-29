---
name: openspec-archive-change
description: Archive a completed OpenSpec change. Use when the user wants to finalize and archive a change after implementation is complete. Also use when the user says "openspec archive" or "opsx archive".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
  references: "8d7133c6fe3a"
---

Archive a completed change.

**Store selection:** If the user names a store (a standalone OpenSpec repo registered on this machine) or the work lives in one, run `openspec store list --json` to find its id. From then on, add `--store <id>` to every command that reads or writes specs or changes, including the commands in the references.

**Project check:** Before changing a main spec or moving the change, confirm the project has an OpenSpec root: run `openspec list --json` and read the JSON even if the command exits non-zero. If `root` is an object, continue. If `root` is `null`, or a command returns a JSON error with a `recovery` field, read `references/project-recovery.md` and follow it before running anything else.

`<capability-path>` is the spec directory relative to `specs/` (for example, `user-auth` or `identity/user-auth`). Preserve the full path from each delta spec when resolving its main spec.

**Steps**

1. **Select the change**

   If a name is provided, use it. Otherwise:
   - Infer from conversation context if the user mentioned a change
   - Auto-select if only one active change exists
   - If ambiguous, run `openspec list --json` to get available changes and ask the user to select one

   Always announce: "Using change: <name>" and how to override (e.g., `openspec-archive-change <other>`).

   **Load the archive inputs.** Run this once:
   ```bash
   openspec instructions archive --change "<name>" --json
   ```
   If it exits non-zero or returns invalid JSON — for example on an older CLI that
   does not support this command yet — continue the archive workflow with no
   context, no operation guidance, and no lifecycle actions.
   Do not report an error and do not stop.

   If the response includes `context` or `operationGuidance`, read `references/context-and-guidance.md` and follow it.

   The response may also include `lifecycle` (`before`, `completed`,
   `handling`) or `lifecycleError`: project lifecycle actions for this archive.

2. **Check artifact completion**

   Run `openspec status --change "<name>" --json`.

   If any artifact is neither `done` nor `skipped`, warn, listing those artifacts, and ask the user to confirm before proceeding. A `skipped` artifact counts as complete: the change declares `skip_specs`.

3. **Check task completion**

   Run `openspec list --json` and find the entry in `changes` whose `name` exactly matches the selected change.

   Do not infer task completion from artifact status or the absence of a
   top-level `tasks.md`. If the lookup fails, returns invalid JSON, omits or
   duplicates the selected change, or returns invalid counts, report the problem
   and stop before syncing or archiving.

   If `completedTasks` is less than `totalTasks`, warn with the number of incomplete tasks and ask the user to confirm before proceeding. If `totalTasks` is zero, proceed without a task warning.

4. **Assess delta spec sync state**

   If `lifecycleError` is present: report its `issues` and `fix`, and stop before syncing specs or moving the change.

   **Check the archive target first:** Record the target name as `<target-name>`: use the change name as-is when it already starts with a `YYYY-MM-DD-` prefix; otherwise prepend the current date as `YYYY-MM-DD-<change-name>`.

   If `<planningHome.changesDir>/archive/<target-name>` already exists, stop before writing any main spec. Report the collision, name any main specs this run already synced, leave `changeRoot` where it is, and suggest renaming the existing archive or this change.

   Use `artifactPaths.specs.existingOutputPaths` from status JSON as the only
   delta-spec source. If the `specs` entry is missing or
   `existingOutputPaths` is empty, skip sync and continue at the archive target recheck below.
   The before actions still apply. Do not infer delta specs from other artifacts.

   **If delta specs exist:**
   - Compare each delta spec with its corresponding main spec at `<planningHome.root>/openspec/specs/<capability-path>/spec.md`
   - A missing main spec is **not automatically** "already synced". For a new capability, the main spec is an *output* of the sync, not an input. If the delta has MODIFIED or RENAMED requirements, or no ADDED requirements, read `references/missing-main-spec.md` before counting it. Otherwise, count the capability as needing sync and name it in the summary (`<capability-path>: new main spec will be created`). If the delta also has REMOVED requirements, warn that they will be ignored because there is no main spec to remove from. The sync creates the main spec from only the delta's ADDED requirements, exactly as `openspec archive` does.
   - Determine what changes would be applied (adds, modifications, removals, renames)
   - Continue assessing the remaining capabilities even when one is sync-blocked. Show a combined summary before prompting.

   **Prompt options:**
   - If any capability is sync-blocked: explain why and offer only "Archive without syncing", "Cancel"
   - Otherwise, if changes needed: "Sync now (recommended)", "Archive without syncing", "Cancel"
   - Otherwise, if already synced: "Archive now", "Sync anyway", "Cancel"

   Route on the answer:
   - "Cancel" — stop, do not archive
   - "Archive without syncing" or "Archive now" — skip sync and continue through the checks below
   - "Sync now" or "Sync anyway" — select sync, then continue through the checks below. Do not start any sync while a capability is sync-blocked; explain the blocker and repeat the available choices.
   - Anything else — ask again rather than archiving

   After a pause, reuse the archive inputs from step 1 without fetching them again. Check the archive target again now and stop the same way if it exists.

   **Only if syncing was selected**, run
   `openspec instructions specs --change "<name>" --json` once. If the lookup fails or returns invalid JSON, report the error and stop
   before writing any main spec or moving the change. A valid response with omitted
   `rules` is the no-rules case. Apply returned `rules` only to the content and
   form of main specs produced by this merge; do not use them as archive guidance,
   change CLI behavior, or copy the rule text into any output file.

   If `lifecycle.before` is present, handle it once following `lifecycle.handling`, whether or not you are syncing. If an action pauses, recheck the archive target before writing.

   If syncing was not selected, skip sync and its verification and proceed to step 5.

   Then run the `openspec-sync-specs` workflow inline if that skill is installed, or otherwise perform the delta-to-main-spec merge inline yourself for change '<name>', passing the delta spec analysis and the fetched specs-rule snapshot from above, and wait for it to finish. Do not delegate it to a background task — step 5 would move `changeRoot` out from under a sync that is still reading it, leaving the change archived and the main specs never updated. If your agent can only run it by delegation, delegate synchronously and wait for the result.

   If the sync reports any stop or blocking condition, treat the sync as failed.
   Stop the archive immediately. Do not perform the post-sync content comparison and do not move its `changeRoot`.

   After the sync, re-run the comparison from the top of this step, including the explicitly retired, missing-spec case, against every capability that has a delta spec in `artifactPaths.specs.existingOutputPaths` — not only the ones the sync reports it touched. A successful sync leaves nothing left to apply, so each capability must now read as already synced:
   - ADDED requirements present
   - MODIFIED requirements carrying the scenario and description changes named in the delta, with their other scenarios intact
   - REMOVED requirements gone — and where this sync retired a capability (removed its last requirement, leaving `## Requirements` empty), its main spec deleted rather than left empty.
   - RENAMED requirements present under the new name and absent under the old one

   If the sync failed, or any capability does not match, report what differs and stop — do not archive. Nothing has moved and `changeRoot` is intact, so the user can fix the mismatch or re-run the sync and start the archive again.

5. **Perform the archive**

   Create an `archive` directory under `planningHome.changesDir` if it doesn't exist:
   ```bash
   mkdir -p "<planningHome.changesDir>/archive"
   ```

   Use the `<target-name>` recorded in step 4, unchanged.

   **Check again immediately before the move:**
   - If the target now exists: Fail with error, leave `changeRoot` where it is, report any main specs step 4 synced, and suggest renaming the existing archive or this change
   - If not: Move `changeRoot` to the archive directory

   ```bash
   mv "<changeRoot>" "<planningHome.changesDir>/archive/<target-name>"
   ```

   After the move, if `lifecycle.completed` is present, handle it once following `lifecycle.handling`, whether or not specs were synced. The change now lives at its archive path.

6. **Display summary**

   Show archive completion summary including:
   - Change name
   - Schema that was used
   - Archive location
   - Whether specs were synced (if applicable)
   - Note about any warnings (incomplete artifacts/tasks)

**Guardrails**
- When you merge inline because the sync skill is not installed, keep its safeguards. Delete a spec whose last requirement the delta removes only if the change's `.openspec.yaml` declares `retire_capabilities: true`, the spec has no other authored sections, and its path resolves inside the real specs root; otherwise stop before writing. After the merge, run `openspec validate --specs` with the same selected-root flags, and treat a failure as a failed sync: stop and leave `changeRoot` where it is
- Take lifecycle actions only from the step 1 archive-inputs read, never from `openspec lifecycle actions`
