# Tasks

This work goes on the `simplify-apply` branch, inside pull request #2485. The project's checks are `pnpm build`, `pnpm lint` and `pnpm test`.

## 1. The CLI reply

- [x] 1.1 Add `trackingFiles` to the apply instructions reply in `src/commands/workflow/shared.ts` and `src/commands/workflow/instructions.ts`, filled from every path the tracked tasks resolve to, readable or not. Verify with new cases in `test/commands/apply-instructions-tasks.test.ts`: one task file, two task files from a pattern, no tracking configured, a tracking file not created yet, and an unreadable file that appears in both `trackingFiles` and `unavailableTrackingFiles`.
- [x] 1.2 Confirm `tasks` is unchanged: the existing assertions on `id`, `description`, `done`, `sourcePath` and `line` in `test/commands/apply-instructions-tasks.test.ts` pass without edits, and JSON mode prints nothing new on stderr.
- [ ] 1.3 Build expected paths in the new tests with `path.join`, and verify the Windows test jobs pass in CI.
- [x] 1.4 Update section 4.6 of `docs/agent-contract.md`: add `trackingFiles`, list the real fields of a `tasks` entry, and say `tasks` is deprecated, will be removed in the next major version, and is replaced by `trackingFiles` and `progress`. Verify by reading the rendered section against a real reply.

## 2. The Apply skill

- [x] 2.1 In the skill surface of `src/core/templates/workflows/apply-change.ts`, replace the two lines about the returned `sourcePath` and `line` with ticking each task in its task file, taken from `trackingFiles`. Keep the line that ticks each task as soon as it is done, and the single reread when the loop ends, reworded so that completion is reported from that reply's `progress` and `state`. Leave the command surface's text as it is. Verify the built skill text contains neither `sourcePath` nor a reread after each task.
- [x] 2.2 Regenerate `skills/openspec-apply-change/` with `pnpm generate:skills`, update its hash with `pnpm regen:parity-hashes` (the Apply lines only), and verify `test/core/templates/skill-templates-parity.test.ts` and `test/core/templates/project-root-guard.test.ts` pass.
- [x] 2.3 Add or adjust a template test that fails if the Apply skill mentions `sourcePath`, and one that fails if the reread-once sentence is missing. Verify both pass, and that the command surface's render is unchanged from `main`.

## 3. The Verify skill

- [x] 3.1 In `src/core/templates/workflows/verify-change.ts`, change the planning-context step and the Task Completion rules to read task descriptions and their state from the files in `trackingFiles`, with counts from `progress`. Keep the rules for `taskTrackingConfigured: false` and for `unavailableTrackingFiles`. Verify the built skill text no longer tells the agent to use the top-level `tasks`.
- [x] 3.2 Regenerate `skills/openspec-verify-change/`, update its parity hash, and verify the template tests and the "Upgrade from releases" checks pass.

## 4. Release notes

- [x] 4.1 Extend `.changeset/shorter-apply-skill.md`, or add a changeset beside it: the reply's new `trackingFiles` field, `tasks` deprecated and removed in the next major version, the Verify skill change, and the reminder to run `openspec update`. Verify with the "Validate Release Tracking" check.

## 5. Evaluation and the pull request

- [x] 5.1 Run the whole suite: `pnpm build`, `pnpm lint` and `pnpm test`. Verify there are no failures beyond the two known ones in `test/binary-installer.test.ts`.
- [ ] 5.2 In `openspec-evals`, add an Apply scenario with about 24 tasks in one task file, and run it with the five existing Apply scenarios, `main` against the branch, on Claude Code and Codex. Verify the report gives, per version: builds that pass, correct ticks, ticks made as the work went on, apply instructions read, input tokens, cache-read tokens and cost per run.
- [ ] 5.3 From the custom schema scenario's runs, verify that with two task files every task is ticked in the file that holds it, before and after.
- [x] 5.4 Run one Apply session with the new skill against the previous CLI release, which has no `trackingFiles`, and verify the tasks are still ticked correctly.
- [x] 5.5 Run three Verify sessions with the new skill: a finished change, a change with one unticked task, and a change with two task files where the unticked task is in the second file. Verify the first reports all tasks complete, and the other two each list the unticked task as a critical issue with counts that match `progress`.
- [ ] 5.6 Rewrite the title and description of pull request #2485 so that it covers the CLI field and the Verify skill, closes #2304 and #2303, and carries the new evaluation results. Verify the author has approved the text before it is posted or anything is pushed.

## Workflow follow-up

- In the next major version, open a change that removes `tasks`, `sourcePath` and `line` from the apply instructions reply. Tracked in issue #2487.
