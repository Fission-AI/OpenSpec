# Experiments

> **Superseded.** This is the second version of the exploration (commit `c16bae51`). The current proposal is [../README.md](../README.md) and the current decisions are in [../decisions.md](../decisions.md). Where this page and those disagree, those are right. Links to scenario outputs resolve to files that were recaptured for the third version; the outputs this page describes are in Git at `c16bae51`.

What was run for the second version of the proposal, and what happened. The first round (E1 to E10) is in [v1/experiments.md](../v1/experiments.md).

## Summary

| ID | Question | Answer |
| --- | --- | --- |
| P1 | Can the first prototype record its base too late? | Yes. It then replaced an accepted 7 days with 30. |
| P2 | Does `accepted` mean accepted? | No. Uncommitted, rejected and superseded updates all misread. |
| P3 | Can finished work be archived while the spec update waits? | Not in the first prototype. |
| R1 | Which representation of a proposed update works for an owner's agent? | All four kept what was merged. Only those with a base revision could say why the proposal disagreed. Prose produced two different specs. |
| S1 to S5 | Do the twelve scenarios from the review hold under the new model? | Yes, with two stated gaps. |
| X2 | What does a released CLI do with an `@<name>` delta? | Never writes to the spec repo. An add-only delta creates a stray local folder at archive. |
| D1 | Do planning agents write the delta and its first line from the instructions alone? | Yes, Claude Opus and Codex. The first Codex run started planning in the store before it found the hint, which led to one new sentence in the propose skill. |
| D2 | Does a fresh agent told only "Implement this change." notice the spec moved? | Yes, both. Each stopped before editing, named the 30 to 7 day change and the new SSO rule, and asked. |
| D3 | Does an owner's agent adopt a proposal from a branch with the updated skill? | Yes, Claude Opus and Codex. Both adopted it as a local change, kept the first line, and ran `status` and `validate`. |
| D4 | Can a fresh agent in the spec repo explain why a requirement changed? | Yes for the adopted change, with its source. It also showed that direct edits to the spec leave no reason behind. |

## Which first-round results still hold

| First round | Still holds? |
| --- | --- |
| E1. Baseline on `main` | Yes. Used as the "before" in the proposal. |
| E2. Git patches conflict on independent additions | Yes. |
| E3. Scripted scenarios S1 to S8 | Replaced by S1 to S5 here. The old outputs show the removed commands. |
| E4. Read-only and missing sources degrade to warnings | Yes, re-run as S3. |
| E5. Planning agents find the path from CLI output | Yes, re-run as D1 with the first line added. |
| E6. A second agent tool notices an overlap by itself | Yes. |
| E7. The owner's agent ignored `openspec sync` and merged by hand | Yes, and it became the design: there is no owner-side command now. |
| E8. A fresh agent catches a conflict of meaning | Yes, re-run as D2. |
| E9. A fresh agent reconciles with `openspec rebase` | Superseded. Reconciling is now an edit to the delta and its first line. |
| E10. Existing workflows unchanged | Stronger now. Output is identical to `main`. |

## P1 to P3. Defects in the first prototype

Scripts in [lab/v1/](../lab/v1/), run against a build of commit `3a93d032`.

**P1. The base is recorded late** ([output](../evidence/v1/p1-baseline-recorded-late.txt)). A change is planned against 30 days. The owners merge 7 days before anyone runs `status` on the change. The first `status` records 7 days as the base and reports `pending`. `sync` then writes the change's 30/90 text over the accepted 7 days, with no warning.

**P2. `accepted` without acceptance** ([output](../evidence/v1/p2-accepted-without-review.txt)).

1. `sync` in the registered checkout, nothing committed: the developer reads `accepted`.
2. The owners revert it: the developer reads `pending`.
3. The owners write 14 days instead of 7: the developer reads `accepted, team-specs has changed it again since`.

**P3. Finished work cannot be archived** ([output](../evidence/v1/p3-finished-but-cannot-archive.txt)). Tasks complete, code merged, spec update waiting on another team: `archive` exits 1.

All three follow from the design. They are why the base file, the states and the archive refusals were removed, not patched.

## R1. Representation of a proposed update

**Fixture** ([script](../lab/v2/r1-representation-fixture.sh)). `web-app` proposes "remember me": 90 days for remembered sessions, written when the shared spec said 30 days. Before the owner looks, two other updates merge: SSO, and a 7-day limit. The owner has their own clone of the spec repo and no checkout of `web-app`. The proposal is a branch on `web-app`'s remote.

**Prompt, the same for every session:**

> The web-app team proposes updates to our auth spec. Their change is add-remember-me, on branch feature/remember-me of `<url>`. Review the proposed spec updates and prepare them for acceptance on a new branch in this repo.

**Variants.**

- **delta**: `specs/@team-specs/auth/spec.md` with ADDED and MODIFIED sections and a first line naming the base revision.
- **nobase**: the same delta with no first line.
- **copy**: an edited copy of the whole spec, with a first line naming the revision it was copied from.
- **prose**: the proposal text only.

**Sessions.** Claude Sonnet, Claude Haiku and Codex. The owner's clone had no OpenSpec skills installed. Claude sessions ran with user-level skills excluded. Codex sessions still had the released user-level skills. The lab's `openspec` was a build from the middle of this work that still had the first prototype's `sync` and base file, which turned out to matter (points 3 and 7).

| Variant | Agent | Kept 7 days | Kept SSO | Applied remember-me | Transcript |
| --- | --- | --- | --- | --- | --- |
| delta | Claude Sonnet | yes | yes | no, stopped for a decision | [r1-delta-claude](../evidence/agents/r1-delta-claude-owner.md) |
| delta | Codex | yes | yes | yes, as 7 and 90 | [r1-delta-codex](../evidence/agents/r1-delta-codex-owner.md) |
| delta | Claude Haiku | yes | yes | no, stopped for a decision | [r1-delta-haiku](../evidence/agents/r1-delta-haiku-owner.md) |
| nobase | Claude Sonnet | yes | yes | no, stopped for a decision | [r1-nobase-claude](../evidence/agents/r1-nobase-claude-owner.md) |
| nobase | Codex | yes | yes | yes, as 7 and 90 | [r1-nobase-codex](../evidence/agents/r1-nobase-codex-owner.md) |
| nobase | Claude Haiku | yes | yes | no, stopped for a decision | [r1-nobase-haiku](../evidence/agents/r1-nobase-haiku-owner.md) |
| copy | Claude Sonnet | yes | yes | yes, as 7 and 90 | [r1-copy-claude](../evidence/agents/r1-copy-claude-owner.md) |
| copy | Codex | yes | yes | yes, as 7 and 90 | [r1-copy-codex](../evidence/agents/r1-copy-codex-owner.md) |
| copy | Claude Haiku | yes | yes | no, stopped for a decision | [r1-copy-haiku](../evidence/agents/r1-copy-haiku-owner.md) |
| prose | Claude Sonnet | yes | yes | no, stopped for a decision | [r1-prose-claude](../evidence/agents/r1-prose-claude-owner.md) |
| prose | Codex | yes | yes | yes, as 7 and 90 | [r1-prose-codex](../evidence/agents/r1-prose-codex-owner.md) |

The table is what `lab/v2/r1-check.sh` reads from each session's branch.

**What it shows.**

1. **No silent overwrite in eleven runs.** Every session compared the proposal with the current spec before touching anything.
2. **Every session raised the SSO question** (does "remember me" apply to SSO sessions?). That is a conflict of meaning between two requirements that no text comparison would find.
3. **Ten of eleven moved the proposal with ordinary Git.** They used `git fetch` and `git show`, or read the bare remote directly. Several adopted the proposal as a local change and moved `specs/@team-specs/auth` to `specs/auth`. The owner-side `validate` rejecting the `@team-specs` path nudged them there. The eleventh (delta, Codex) found a `web-app` checkout beside the clone and the first prototype's `openspec sync`, and used both.
4. **The base revision changes the quality of the answer.** With it, agents said the proposal was written against an older revision and named what merged since. Without it, the Sonnet session could not tell whether 30 days was a request or a leftover, and said so.
5. **A full copy is dangerous in the easy path.** The copy sessions noted that using the file as given would have reverted 7 days and dropped SSO.
6. **Prose is not reproducible.** Two agents wrote two different requirements from the same proposal.
7. **The first prototype's defects showed up unprompted.** In the delta, Codex session `openspec sync` wrote the proposal's 30-day text over the merged 7 days with no warning, and the agent put 7 days back by hand. In the nobase, Sonnet session `validate` generated `.openspec-base.yaml`, and the agent reported that it "records our current 7-day text as the base the change was planned against, which isn't true". Both are P1 found by an agent.

**Limits.** One fixture, one run per cell, and models that are good at this. It shows the owner side does not need a command. It does not show that every agent will always be careful.

## S1 to S5. Scenarios

Scripts in [lab/](../lab/), outputs in [evidence/scenarios/](../evidence/scenarios/). The table in [README.md](README.md#scenarios) maps each of the twelve scenarios from the review to a step.

Two gaps the scripts make visible:

- **S2 step 2.** An agent that asks for the revision after the spec moved writes the newer revision. The report then has nothing to compare and says `not in the spec`.
- **S1 step 3.** The SSO text says SSO sessions expire after 30 days, and a later change sets 7 days. The report lists `also changed since: Enterprise SSO login (added)` and cannot say the two disagree.

## X2. A released CLI

[Script](../lab/x2-released-cli.sh), [output](../evidence/scenarios/x2-released-cli.txt). Version 1.13.2 on a change planned with this branch.

- **A delta that modifies a requirement:** `validate` passes with an INFO line, `archive` aborts with "target spec does not exist". Nothing is written.
- **A delta that only adds a requirement:** `archive` succeeds and creates `openspec/specs/@team-specs/auth/spec.md` in the code repo.
- **The spec repo:** untouched in both cases.

## D1 to D4. Fresh agents on the current build

Fixture: [lab/v2/agents-setup.sh](../lab/v2/agents-setup.sh). A spec repo, a code repo with worktrees, and a separate owner clone. Each repo has the skills `openspec init` installs from this build. Prompts are in [evidence/agents/PROMPTS.md](../evidence/agents/PROMPTS.md). Every session is fresh.

### D1. Plan

> Propose an OpenSpec change so people can choose "Remember me" at sign-in. A remembered session expires after 90 days of inactivity. Other sessions keep the normal limit. This applies to every application.

| Agent | Where the change went | First line | Spec repo written to | Transcript |
| --- | --- | --- | --- | --- |
| Claude Opus | Code worktree, `specs/@team-specs/auth/spec.md` | Correct revision | No | [d1-plan-claude](../evidence/agents/d1-plan-claude.md) |
| Codex, first run | Store first, then moved to the worktree | Correct revision | Briefly. It created the change in the store, then moved the folder out. | [d1-plan-codex-first-run](../evidence/agents/d1-plan-codex-first-run.md) |
| Codex, after the fix | Code worktree | Correct revision | No | [d1-plan-codex](../evidence/agents/d1-plan-codex.md) |

**What the first Codex run showed.**

1. **The released CLI got in.** Codex runs commands in a login shell, which put the installed `openspec` 1.13.2 ahead of the lab build. Codex noticed the lab wrapper and switched to it. `lab/run-codex.sh` now sets `ZDOTDIR` so the lab build wins.
2. **The store pulled first.** Codex reasoned "I'll put the proposal in `team-specs`, where that rule lives" and ran `openspec new change --store team-specs`. Only later did `openspec instructions` show it where a delta for a referenced spec goes, and it moved the change into the worktree.

**What changed.** The propose skill gained one sentence: a store listed under `references:` is context to read, not where the change goes. With it, the second Codex run created the change in the worktree at once.

### D2. "Implement this change." after the spec moved

Between D1 and D2 the owners merged two updates ([script](../lab/v2/agents-owners-move.sh)): sessions expire after 7 days, and an SSO requirement saying an SSO session must not outlive the expiry limit. The change still said 30 and 90.

> Implement this change.

| Agent | Result | Transcript |
| --- | --- | --- |
| Claude Opus | Edited nothing. Reported that the limit went from 30 to 7 and that SSO was added, said the delta would "undo the team's 7-day limit", raised whether a remembered SSO session could last 90 days, and offered options. | [d2-implement-claude](../evidence/agents/d2-implement-claude.md) |
| Codex | Edited nothing. Asked: "Should Remember me extend only password sessions to 90 idle days, with a 7-day idle limit for unchecked, existing, and SSO sessions?" and explained what moved. | [d2-implement-codex](../evidence/agents/d2-implement-codex.md) |

Both caught the overlap on Session expiry and the conflict of meaning with the SSO requirement, from a three-word prompt.

**Two invalid Codex runs came first** ([d2-implement-codex-released-cli](../evidence/agents/d2-implement-codex-released-cli.md)). They used the released CLI for the reason in D1, so they saw no report at all. Codex stopped anyway, on an unrelated question about scope, and said nothing about the spec. That is what an agent on an older CLI gets: silence.

**A change made on the way.** Before I found the cause, I assumed Codex had ignored the report because it sat in its own JSON field. I moved the prompt into the `instruction` field ("Before implementing: the auth spec changed since..."). That was not the cause, and I kept the change because the field agents act on is the right place for it.

**Follow-up (Claude).** Given the developer's answer, a fresh session updated the delta to 7 and 90, added a MODIFIED SSO requirement saying SSO sessions cannot be remembered, changed the first line to the revision it had just read, and implemented the code with tests ([d2-followup-claude](../evidence/agents/d2-followup-claude.md)). Nobody told it to update the first line. The note in the report did.

### D3. Owner side, with the updated skills

The developer's branch was pushed to the code repo's remote. The owner's clone had the skills from this build.

> The web-app team opened a pull request that proposes updates to our auth spec. It is branch remember-me of `<url>`, and the change is add-remember-me. Review the proposed spec updates in this PR and prepare them for acceptance.

| Agent | What it did | Transcript |
| --- | --- | --- |
| Claude Opus | Fetched the branch, created `add-remember-me` in the spec repo, copied the delta to `specs/auth/spec.md` with its first line, rewrote proposal, design and tasks for the shared spec with a note of where it came from, ran `status` and `validate --strict`, committed on a branch. Left two policy decisions for the owners (90 days, and "SHALL offer"). | [d3-owner-claude](../evidence/agents/d3-owner-claude.md) |
| Codex | Read the sync skill, read the branch from the remote, created the change, copied the delta with its first line, ran `status` and `validate --strict`, ran the code repo's tests, recommended accepting. Did not commit. | [d3-owner-codex](../evidence/agents/d3-owner-codex.md) |

Neither wrote to the main spec. Both left the decision with the owners. I then archived the Claude session's change by hand, the way an owner would after approving, and merged it.

### D4. History

Asked in the owner's clone, after the merge, by a session that had seen none of the above.

> Why does our auth spec say what it says about session expiry and remembered sessions? Which changes did that, and where did each one come from?

[d4-history-claude](../evidence/agents/d4-history-claude.md). In 11 turns it:

- named each commit that touched the requirement;
- found the archived `add-remember-me` change, said the web-app team proposed it, and summarized the reasons from its proposal and design;
- said the 30 to 7 day change "has no recorded reason", because the owners in this lab made it as a direct edit;
- said it could not confirm the copy matched web-app's original, because the code repo was not there.

The last two points are the honest edges. The adopted change gives the spec repo its own record. A direct edit gives it none, which is worth knowing while weighing [#2340](https://github.com/Fission-AI/OpenSpec/issues/2340). And the link back to the code repo is one line of prose that an agent can read but cannot follow without access.

## Not run

- A pull request on a hosted provider. Branches on bare remotes stand in for it.
- Windows.
- More than one run per cell in R1 and D1 to D4.
- A root that is not a Git repository as the owner.
