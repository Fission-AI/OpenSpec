# Design

## Context

See proposal.md for the motivation. The facts that shape the approach:

| Skill | Words in `SKILL.md` before this change |
| --- | --- |
| Update | 1,733 |
| Sync | 2,377 |
| Archive | 2,871 |
| Verify | 2,981 |
| Bulk archive | 3,499 |
| Onboard | 2,654 |
| New | 1,074 |
| Continue | 1,655 |
| Fast-forward | 1,881 |

The last four rows are not shortened (decision 7).

- Each skill is generated from a template in `src/core/templates/workflows/`. The generated files under `skills/` are committed, and two test files hold a line for every skill: `test/core/templates/skill-templates-parity.test.ts` (hashes) and `test/core/templates/project-root-guard.test.ts` (the project check).
- Explore, Propose and Apply already ship reference files, so the generator, `openspec init` and `openspec update` handle them today. Nothing new is needed there.
- The evaluation project has scenarios for Explore, Propose and Apply only.

## Goals / Non-Goals

**Goals:**

- Each of the five skills in scope is shorter and behaves as it did before.
- The normal path of each skill reads without the rare cases in the way.
- Every skill is compared old against new before it merges.

**Non-Goals:**

- A word-count target. A line is judged on whether an agent needs it, not on length.
- Changing what any skill does, the CLI or the schemas.
- Merging New, Continue and Fast-forward into fewer skills (#2298).
- Shortening Onboard, New, Continue or Fast-forward (decision 7).

## Decisions

### 1. Behaviour stays the same; the text gets shorter and better

Each of the five skills keeps doing what it does today: the same steps, the same questions to the user, the same points where it stops, and the same handling of stores, custom schemas and lifecycle actions. Its instructions get shorter.

Shortening is not the only edit allowed. Where a skill's text is out of date, wrong or unclear, it is corrected too, its description included. The builder proposes each improvement in the section where it comes up, and the maintainer decides it as they decide a cut. An improvement that would change behaviour a spec describes is put to the maintainer as its own question: it goes in here with a spec change, or into a change of its own.

**Why:** with behaviour unchanged, the old and new versions can be compared directly, and one kind of test fits all five skills. Improvements ride along because every line is being read anyway; the maintainer set this after the work began: "any improvement to the skills is fair game".

**Alternative considered:** also make the behaviour changes the tracking issue (#2341) lists, such as safer merging in Sync, moving folders with the CLI in Archive, and a shorter Onboard tutorial. Not chosen: each needs its own spec changes and testing, so each gets its own change later.

### 2. Spec changes only to correct a spec, each decided by the maintainer

The change began with no spec files and `skip_specs: true` in its `.openspec.yaml`. It now has two delta specs, for Sync (`specs/specs-sync-skill/spec.md`) and Archive (`specs/opsx-archive-skill/spec.md`), so that setting is gone. Each delta corrects the spec where it did not describe what the skill does; no behaviour changes. For Sync:

- **"No changes needed".** The spec asked for an exact sentence the skill never contained. It now asks for the behaviour: report that no main spec needed changing. Agents already do this.
- **MODIFIED requirements.** The spec said to replace the requirement with the delta's version. The skill has always merged: it applies the delta's changes and keeps scenarios the delta does not mention. The spec now says that.

For Archive:

- **"In the experimental workflow".** Gone from the first requirement, as from the skill's description.
- **Skipped artifacts.** The spec warned about any artifact not `done`. The skill has counted a `skipped` artifact as complete since #1399. The spec now says `done` or `skipped`.
- **"Suggest reviewing if archive was intentional".** No version of the skill ever said it, and the user has already confirmed each warning before the archive. The line is gone.

One line is left for later: Archive's spec quotes a yes/no sync prompt while the skill offers three choices. It goes with the cleanup of the `/opsx:*` names in the skill specs.

**A behaviour change that was tried and taken out.** For a few hours on 2026-12-27 Sync stopped when a MODIFIED requirement left out a scenario the main spec has, as `openspec validate` and `openspec archive` do. Review showed what that costs: a change written before another change added a scenario to the same requirement is blocked, Bulk archive's "older first" order fails for the newer change, and Archive and Bulk archive still describe the old merge. In every session `main`'s text kept the scenario, named it and warned that the delta is out of date, and the tracking issue's goal for Sync is "without making the user manage the merge". So Sync keeps scenarios the delta does not mention, as before. Agreeing with the CLI here would be its own change, covering Sync, Archive and Bulk archive together.

If a cut would break a requirement in a skill's existing spec, it still counts as a behaviour change: it is left out, or put to the maintainer as its own question (decision 1).

**Why:** specs describe behaviour. Where a spec asks for a sentence instead of behaviour, or says something the skill does not do, the spec is corrected so the two keep agreeing.

**Alternative considered:** add a requirement about skill length so the change has a spec. Not chosen: length is not behaviour a user relies on, and the schema says not to invent a requirement to satisfy validation.

### 3. A line stays only if an agent would not work it out

For each line of a skill, ask: would a capable agent do this without being told? The line stays only if one of these holds:

- the agent cannot see the information, for example what a CLI field means;
- our own text, or the CLI's output, would point it the wrong way;
- a mistake is costly: lost work, a repeated lifecycle action, or a write the user did not approve.

Two checks back each answer: what the CLI already prints at that moment, and why the line was added. A line added to fix a reported problem stays.

The maintainer and the builder go through each skill together, one section at a time. The builder shows the section as it is and says what it would keep, cut or move, and why. The maintainer decides each point. Nothing is edited until the whole skill has been gone through.

**Why:** it is the test already used on Explore and Propose.

**Alternative considered:** keep every line and move the long parts into reference files. Not chosen: an instruction the agent still has to follow costs the same wherever it sits.

### 4. Rare cases move to reference files inside each skill

Text an agent needs only sometimes moves out of `SKILL.md` into a file under that skill's own `references/` folder, and `SKILL.md` says when to read it. Examples: a project with no OpenSpec root, an older CLI, lifecycle actions.

Text needed on every run is not moved. It is shortened in place or cut.

Each skill ships its own reference files and never reads another skill's. Text that several skills share is generated from one source, and each reference file is named in its skill's template, so install and update track it by name.

**Why:** the normal path gets short and the rare case loses nothing.

**Alternative considered:** one references folder shared by all skills. Not chosen: a skill can be installed without the others.

### 5. The shared opening block is shortened as in Propose

All nine skills open with the same block of about 475 words on choosing a store and checking that the project uses OpenSpec. Each of the five in scope gets the version Propose uses, about 120 words: two short paragraphs, plus `references/project-recovery.md` for the case where no OpenSpec root is found. That reference is generated from the shared text, not retyped.

A skill whose spec asks for a different check keeps it.

**Why:** it is the largest single cut, about 350 words per skill, and the rare cases keep every word.

**Alternative considered:** leave the block alone until the open pull request #2369 is settled. Not chosen: each skill would stay about 350 words longer for an unknown time.

### 6. The `/openspec` router skill is left unchanged

The `/openspec` router, the skill that picks the right OpenSpec skill when the user names none, is not edited in this change.

**Why:** it is 852 words, already keeps its rare cases in reference files, and the tracking issue (#2341) says to keep it for now.

**Alternative considered:** treat it as one more skill. Not chosen: there is little left to cut.

### 7. One pull request per skill, in the tracking issue's order

Five pull requests. Each holds one skill's template, its regenerated files, its own test edits and a changeset, and says "Part of #2341".

Order: Update, Sync, Archive, Verify, Bulk archive. Sync merges before Archive, and Archive before Bulk archive, as the tracking issue asks: Archive runs Sync's merge, and Bulk archive repeats Archive's steps.

Two test files hold a line for every skill (the skill hashes and the project check). Pull requests open at the same time conflict there; the one that merges second takes `main` in and keeps both lines.

**Onboard, New, Continue and Fast-forward are not shortened.** On 2026-12-28 the maintainer set Onboard's shortening aside for now, after its text had been gone through with him and before anything was built. The same day he decided that New, Continue and Fast-forward are not shortened either; they had not been started. No file of these four skills was changed. Their 24 tasks were taken out of tasks.md, and the plan now covers the five skills that shipped.

**Why:** a problem in one skill does not hold up the others, and it is how Explore, Propose and Apply shipped.

**Alternative considered:** one pull request for all the skills. Not chosen: it is too large to review, and one failed evaluation would block every skill.

### 8. Every skill is tried old against new in single sessions

Before a skill's pull request is marked ready, each test the tracking issue (#2341) names for that skill is run twice: once with today's skill and once with the shortened one. Same request, same starting project, a fresh Claude Code session each. The two should behave alike: the same kind of questions, the same files written, the same stopping point. Each reference file is also checked to be installed and to be read when its case comes up. The results, including what did not work, go in the pull request description.

Tests for the two skills that get single sessions only:

- **Update:** a small wording change, a scope change that affects several artifacts, a user who rejects a proposed edit.
- **Verify:** a correct implementation, a ticked but unfinished task, a behaviour regression, a removed requirement.

**Why:** it is cheap, and in these two skills a difference shows up in the conversation, where the user can correct it.

**Alternative considered:** a full evaluation for all five. Not chosen: it needs new scenarios for every skill.

### 9. Sync, Archive and Bulk archive also get a full evaluation

Sync, Archive and Bulk archive get the single sessions and also a full evaluation in the evaluation project: ten runs per scenario, today's skill against the shortened one, on Claude Code and on Codex. A skill ships only if no measure clearly drops.

Scenarios, from the tracking issue (#2341):

- **Sync:** new and modified requirements, a repeated sync, concurrent changes, a retired capability, invalid delta files.
- **Archive:** changes already synced and not yet synced, incomplete tasks, a failed sync, an archive name that already exists, lifecycle actions.
- **Bulk archive:** independent changes, overlapping specs, an archive name that already exists, a batch where one change fails.

**Why:** these three edit the main specs and move folders. A mistake there loses work and may not show in the conversation.

**Alternative considered:** single sessions only, as for the other two. Not chosen: one session cannot show a mistake that happens one time in ten.

**Sync shipped on a trial.** On 2026-12-27 the maintainer decided that a trial in the evaluation project is enough for Sync: one run per scenario of its eight scenarios, `main` against the shortened skill, on Claude Code and on Codex. The trial found one drop (after a partial sync the new text did not say the change is still active), which was fixed and run again; that text passed every check on both agents. The stop on a MODIFIED block was then taken out (decision 2), and the trial ran once more on the final text (`24312704`): every check passed for `main` and for the shortened skill, on both agents. The ten-run evaluation was not run for Sync.

**Archive shipped on a trial.** On 2026-12-28 the maintainer decided that a trial in the evaluation project is enough for Archive: one run per scenario of its nine scenarios, `main` (`a3a5b042`) against the shortened skill (`21d3fab2`), on Claude Code and on Codex. On Claude Code every check passed for both. On Codex every check passed except one, in one run of the shortened skill: in the scenario where the sync fails validation, its report said "both due-date specs" without naming them. The run of `main` wrote the same sentence and passed only because both names appear earlier in the same reply, and the skill's text for that case is the same in both versions, so it is not counted as a drop. The ten-run evaluation was not run for Archive. Bulk archive was not decided then; decision 10 later replaced its ten runs.

**Verify gets a trial as well.** Verify is one of the two skills that get single sessions only. On 2026-12-28 the maintainer asked for Verify scenarios in the evaluation project too, so its pull request waits for a trial there: one run per scenario, `main` against the shortened skill, on Claude Code and on Codex. The trial ran that day on eight scenarios, `main` (`b5f9e260`) against the shortened skill (`ec1ca39f`): every check passed for the shortened skill on both agents. `main` failed one check once, on Codex: with the open task in a second task file, its report closed with a sentence of its own instead of "Fix before archiving". The closing sentences are the same text in both versions, so no instruction was added for it, and the maintainer decided the trial is enough. Update is not decided by this.

### 10. Evaluation scenarios are requested from another thread, after each skill is shortened

The scenarios for the full evaluation do not exist yet, and this change does not write them. Once one of the three skills is shortened and its draft pull request is open, the builder drafts a prompt for the thread that owns the evaluation project. The prompt says which scenarios that skill needs, the starting state of each, and what counts as a correct result. It goes out skill by skill, so the scenarios for Sync are built while Archive is being shortened. The scenarios are then built there as a separate change, with the maintainer's detailed review.

The pull requests for Sync, Archive and Bulk archive stay drafts until their scenarios exist and have been run. Update does not wait for this. Verify waited for its trial (decision 9).

**The evaluation thread decides how.** On 2026-12-28 the maintainer decided that the thread that owns the evaluation project chooses the scenarios, the checks and the number of runs for the work done here. This replaces the ten runs decision 9 set for Bulk archive. Bulk archive's prompt had already gone out in the earlier form, with scenarios and a suggested size; the evaluation thread is free to set those aside.

**Why:** the evaluation project is a separate repository with its own thread of work. The prompt follows the shortening because the shortening shows what to test: for Update, the cases most worth a scenario were the part moved to a reference file and a line that was cut.

**Alternative considered:** write the scenarios inside this change. Chosen at first, then revised by the maintainer.

## Risks / Trade-offs

- [The open pull request #2369 rewrites the same opening block in all thirteen skills] → Whichever merges second resolves the overlap. The reference file is generated from the shared text, so most of it should be regenerating files. This has not been tried.
- [A cut line turns out to matter in a case the single sessions did not cover] → A line added by a fix for a reported problem is kept (decision 3), and each pull request lists what was cut so a line can be restored, as happened for Explore in #2478.
- [Sync, Archive and Bulk archive wait on scenarios built elsewhere] → Update does not wait, and the three stay as draft pull requests until then.
- [Update's single sessions were run on Claude Code only] → Accepted for now. A difference in this skill shows in the conversation.
- [Platforms] → No platform-specific behaviour. Reference files are plain Markdown, installed by the same code that installs Explore's and Propose's on macOS, Linux and Windows. Each pull request's Windows CI jobs confirm it.
