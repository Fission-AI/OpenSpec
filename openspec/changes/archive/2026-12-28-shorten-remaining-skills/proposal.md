# Proposal

## Why

Nine OpenSpec skills still carried about 20,700 words of instructions. Much of that is text a capable agent works out by itself, or needs only in a rare case, and every one of the nine opens with the same block of about 475 words. Explore, Propose and Apply have already been shortened under the tracking issue #2341; this change does the same for five of them. The other four were dropped on 2026-12-28 (design.md, decision 7).

## What Changes

- Shorten the instructions of five skills: Update, Sync, Archive, Verify and Bulk archive. What each skill does stays the same.
- Correct text that is out of date, wrong or unclear while each skill is gone through.
- Cut lines an agent would follow without being told. Keep a line only when the information is hidden from the agent, our own text would mislead it, or a mistake is costly.
- Move text needed only in rare cases into reference files that ship inside each skill, and have `SKILL.md` say when to read them.
- Replace the opening block on choosing a store and checking the project with the short version Propose uses, in these five skills.
- Ship one pull request per skill, each compared old against new before it merges. Sync, Archive, Verify and Bulk archive are also run in the evaluation project.

Not part of this change:

- Onboard, New, Continue and Fast-forward. They keep today's text.
- The `/openspec` router skill.
- The behaviour changes #2341 lists for these skills, such as safer merging in Sync, moving folders with the CLI in Archive, and a shorter Onboard tutorial. Each gets its own change.
- Writing the evaluation scenarios. This change only drafts the request for them.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `specs-sync-skill`: wording only. The "no changes needed" scenario describes the behaviour instead of an exact sentence, and the MODIFIED scenario says the skill merges instead of replacing.
- `opsx-archive-skill`: wording only. The first requirement no longer says "in the experimental workflow", the artifact check counts a `skipped` artifact as complete, and the summary with warnings no longer asks to "suggest reviewing if archive was intentional".

## Impact

- **Skill text:** the five templates in `src/core/templates/workflows/` and the generated files under `skills/openspec-*/`, including new `references/` folders.
- **Users:** after `openspec update`, each of the five skills is shorter and has reference files beside its `SKILL.md`. The skills behave as before.
- **Tests:** `test/core/templates/skill-templates-parity.test.ts` and `test/core/templates/project-root-guard.test.ts` hold a line per skill and change with each pull request.
- **Other work:** the open pull request #2369 edits the same opening block in every skill.
- **Evaluation project:** needs new scenarios for Sync, Archive, Verify and Bulk archive, built there as separate changes.
- **Main specs:** `specs-sync-skill` and `opsx-archive-skill` change when this change is archived.
- **No change** to the CLI or the schemas.
