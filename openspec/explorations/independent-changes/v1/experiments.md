# Experiment log

> **Superseded.** This is the first version of the proposal (commit `3a93d032`), kept for reference. `openspec sync`, `openspec rebase`, `.openspec-base.yaml` and the `pending` / `accepted` / `stale` states described here were removed. The current proposal is [../README.md](../README.md), and [../feedback-response.md](../feedback-response.md) says what changed and why.

Each entry says what was asked, what was tried, what happened, and what it changed. Scripts are in [lab/](../lab/v1/). Outputs are in [evidence/](../evidence/v1/).

Labels used below:

- **Verified:** a script or agent run in this folder shows it.
- **Inference:** reasoned from verified results, not run.
- **Open:** not known.

## Summary

| # | Question | Result | Changed the design? |
| --- | --- | --- | --- |
| E1 | What does OpenSpec do today? | Forks a local spec, or plans in the shared checkout and silently loses an accepted update | Set the bar |
| E2 | Can a Git patch carry a proposed update? | No. Two independent additions conflict | Yes: kept requirement-level deltas |
| E3 | Do independent and overlapping updates behave correctly? | Yes, scripted S1 to S8 | Yes: added the history check (S8) |
| E4 | Does it work without write access, or without the shared specs at all? | Yes | No |
| E5 | Will an agent find the new path by itself? | Not at first. Yes after the hint moved earlier | Yes: hint moved into `instructions create` |
| E6 | Does an overlapping plan from a second agent tool work? | Yes (Codex, sandboxed) | No |
| E7 | Will a spec owner's agent use `openspec sync`? | Not for three runs. Yes once the change folder itself named the command | Yes: hint added to `.openspec-base.yaml` |
| E8 | Can a fresh agent resume after the spec moved? | Yes, and it caught a conflict the tool did not flag | Yes: `status` now prints a `git diff` command |
| E9 | Can a fresh agent reconcile a same-requirement overlap? | Yes (Codex) | No |
| E10 | Do existing workflows still work? | Yes, with one behavior change | No |

## E1. Baseline on `main`

**Question.** What happens today when a change beside the code needs to update a shared spec?

**Why.** Every claim of improvement needs a measured starting point.

**Tried.** `b1-baseline-today.sh` against a build of `main` at `7413e414`. Three cases: a local change with an ADDED `auth` delta, the same with MODIFIED, and the documented path of planning in the store with `--store`.

**Result (verified).** [b1-baseline-today.txt](../evidence/scenarios/b1-baseline-today.txt)

- ADDED: `archive` creates a new local `openspec/specs/auth/spec.md`. The shared spec is unchanged.
- MODIFIED: `archive` aborts with "target spec does not exist".
- `--store`: both changes are written into the single registered checkout. Neither code worktree carries a plan. Two changes modify "Session expiry". After both archive, the accepted 7-day limit is 30 again. `validate` had reported both as valid.

**Learned.** There are two separate problems. A change has no way to address a spec it does not own. And nothing remembers what a change was planned against.

**Influence.** These became the two pieces of the design: the `@<store-id>` address and the planning base.

## E2. Git patches as proposed updates

**Question.** Is a delta spec needed at all? A change could carry a patch against the shared spec.

**Why.** [#2340](https://github.com/Fission-AI/OpenSpec/issues/2340) asks whether Git can replace deltas. If it can here, the design gets smaller.

**Tried.** `x1-git-patch-alternative.sh`. Two changes each append one unrelated requirement to the same spec. The owner applies both with `git apply --3way`.

**Result (verified).** [x1-git-patch-alternative.txt](../evidence/scenarios/x1-git-patch-alternative.txt). The second patch conflicts.

**Learned.** Line-based patches conflict on the most common case, two additions at the end of a file. Requirement-level deltas do not, because position does not matter.

**Influence.** Kept deltas for updates to specs someone else owns. This does not argue against #2340 for specs that live with the code, where Git merges on a branch are already the review.

## E3. Scripted scenarios S1 to S8

**Question.** Does the model hold across the scenario table in #2344?

**Tried.** One script per scenario, each with real repos, a bare origin, worktrees and an owner's clone.

**Result (verified).**

| Scenario | Outcome | Output |
| --- | --- | --- |
| S1 Two worktrees, different requirements | Both accepted. The first survives the second. | [s1](../evidence/v1/s1-independent.txt) |
| S2 Same requirement | Second is `stale`. `sync` refuses and writes nothing. After reconcile and `rebase` it applies. | [s2](../evidence/v1/s2-overlap.txt) |
| S3 Read-only source, and no source | Planning works. `sync` in the read-only checkout fails with `EACCES` and the owner's clone takes it. With no checkout, state is `unavailable`, `validate` warns and exits 0. | [s3](../evidence/v1/s3-readonly.txt) |
| S4 Abandoned, and partly accepted | Deleting the change leaves no trace. Mixed per-requirement states. `archive` waits. `--skip-specs` drops the rest. | [s4](../evidence/v1/s4-abandoned-partial.txt) |
| S5 Local and external specs with the same name | The path decides. An undeclared `@ref` is a `validate` error. A new shared capability is created in the store. | [s5](../evidence/v1/s5-ownership.txt) |
| S6 Central planning in the store | Same guard, no `@` needed. | [s6](../evidence/v1/s6-central-planning.txt) |
| S7 Repo-local, one pull request | Unchanged, plus `.openspec-base.yaml`. | [s7](../evidence/v1/s7-repo-local.txt) |
| S8 Accepted, then rewritten later | Still `accepted`, and `archive` works. | [s8](../evidence/v1/s8-accepted-then-changed.txt) |

**What failed first.** S8 did not exist until the agent chain exposed it. After three changes were accepted in sequence, the first two read `conflict` and `stale`, because a later accepted change had rewritten their requirements. Their `archive` would have been blocked for no good reason.

**Influence.** Added a history check. If a proposed requirement no longer matches the owning spec, OpenSpec asks the owning repo's Git history whether that exact text was ever committed. If so the update is `accepted`. This keeps "nothing stored" intact. The cost is that it needs history (see Limits in the README).

## E4. Read-only and missing sources

Covered by S3 above. Called out because it is a hard requirement in #2344.

**Verified.** The developer's side never writes outside the code worktree. In every agent run below, `git status` in the registered store checkout stayed clean.

**Inference.** A CI machine with no store checkout can still validate the change's own structure, because `unavailable` is a warning. Not run in a real CI.

## E5. Do planning agents find the path? (a1, a2)

**Question.** A developer says "propose a change to support enterprise SSO" in a code worktree. Does the agent write an `@team-specs` delta without being told?

**Tried.** Two headless Claude sessions with the propose skill, in two worktrees of `web-app`, which lists `team-specs` under `references:`.

**Round 1 (failed, verified).** [round1-a1](../evidence/v1/agents/round1-a1-propose-sso.md), [round1-a2](../evidence/v1/agents/round1-a2-propose-expiry.md)

- a1 invented a new local `enterprise-sso` spec. This is the same fork as the baseline.
- a2 stopped and asked whether to create the change in the store or write a local override.

Neither knew a local change could target the shared spec. The guidance existed, but only in the instructions for the specs artifact, which the agent reads after it has decided where the change lives.

**Fix.** The referenced-store block, with one sentence on how to propose a change to a spec it owns, now also appears in `openspec instructions create`.

**Round 2 (worked, verified).** [a1](../evidence/v1/agents/a1-propose-sso.md), [a2](../evidence/v1/agents/a2-propose-expiry.md)

- a1 wrote `specs/@team-specs/auth/spec.md` with five requirements, plus a local `sso-connections` spec for the app's own admin screens.
- a2 wrote a MODIFIED "Session expiry" delta at the same address. The base was recorded.
- Both told the user that a spec owner runs `openspec sync`.

**Learned.** The hint has to arrive at the moment of the decision. Also, as E7 later showed, these sessions were running the released skills, not this branch's. The CLI output alone was enough.

## E6. A second agent tool, overlapping on purpose (a3)

**Question.** Does a different agent, sandboxed to its worktree, behave the same?

**Tried.** Codex with `--sandbox workspace-write` in a third worktree: "remember me" sessions that last 90 days. This overlaps a2's requirement.

**Result (verified).** [a3](../evidence/v1/agents/a3-codex-propose-remember.md). It wrote the delta at `specs/@team-specs/auth/spec.md` and recorded the base against the 30-day text. It also read the sibling worktree, saw the 7-day proposal, and noted the overlap in its own proposal.

**Lab noise.** Codex first ran the Homebrew-installed `openspec` rather than the lab build, noticed the lab wrapper, and switched. That cost several commands and is a fixture problem, not a product one.

## E7. Does the spec owner's agent use `openspec sync`? (a4 to a7)

**Question.** A spec owner in their own clone says "take the web-app team's proposed auth updates onto a new branch". Does the agent run `openspec sync <path>`?

**Tried.** Four runs with the same prompt.

| Run | What changed before it | What the agent did |
| --- | --- | --- |
| a4 | Nothing | Merged by hand. Correct result. Said `openspec status` could not see the change from there. |
| a5 | Added a paragraph to the sync skill | Merged by hand again. |
| a6 | Moved the paragraph into step 1 of the skill | Merged by hand again. |
| a7 | Added two comment lines to the `.openspec-base.yaml` header naming the command | Ran `openspec sync --dry-run`, then `openspec sync`. Cited the base file as the reason. |

Transcripts: [a4](../evidence/v1/agents/a4-owner-takes-sso.md), [a5](../evidence/v1/agents/a5-owner-takes-sso-v2.md), [a6](../evidence/v1/agents/a6-owner-takes-sso-v3.md), [a7](../evidence/v1/agents/a7-owner-takes-sso-v4.md).

**What went wrong with a5 and a6.** The sessions never read the edited skill. A headless Claude session loaded the released `openspec-sync-specs` skill from the home folder in preference to the one in the lab repo. So a5 and a6 say nothing about whether the skill text works.

**Learned (verified).** A hint inside the artifact the agent is already reading works even with old skills. Skill text only helps users who have updated their skills.

**Learned (verified).** In all four runs the result was correct, and the agent left the app's own `sso-connections` delta out without being told. Hand-merging is not wrong. It skips the stale check, which is the part worth having.

**Open.** Whether this branch's sync skill text leads an agent to `openspec sync`. It is short and was left in.

**Influence.** The base file header now names the command. This is the cheapest fix found, and it does not depend on skill versions.

## E8. Fresh agent resumes after the spec moved (a8)

**Question.** This is the primary experiment in #2344. SSO is accepted while the expiry change is still in flight. Can a fresh agent say what the change was planned against, see what moved, and reconcile without losing SSO?

**Tried.** SSO merged into `team-specs`. A new Claude session in the expiry worktree: "I did not write this, the shared spec may have moved, tell me what it was planned against and whether it still applies, then implement it."

**Result (verified).** [a8](../evidence/v1/agents/a8-resume-expiry.md)

- It named the spec (`@team-specs/auth`), the planned revision (`071b982`) and the current one (`05f78aa`), all from `openspec status`.
- "Session expiry" was unchanged, so its state was `pending`, not `stale`. That is correct: the two changes touch different requirements.
- It then read the current spec and found that the newly accepted "SSO session expiry" requirement has a scenario that says 30 days. Syncing 7 days as written would leave the spec contradicting itself.
- It implemented the code, paused before the spec step, and asked whether to widen the delta.

**What did not work.** The agent could not see what had changed in the rest of the spec. `status` told it the revision moved and nothing more. It compared against the base file by hand and said so.

**Learned.** Per-requirement states catch same-requirement overlap. They do not catch a conflict with a requirement the change does not touch. Recording the revision turned out to be useful for exactly this: it tells the reader to go and look.

**Influence.** When the owning repo moved, `status` now prints the `git diff <planned-revision> -- <spec>` command. E9 shows an agent using it.

**After the run.** The delta was widened by hand to cover the SSO scenario, rebased, synced from the owner's clone and merged.

## E9. Fresh agent reconciles a same-requirement overlap (a9)

**Question.** The "remember me" change was planned against the 30-day text. The 7-day change has since been accepted. Does a fresh agent keep 7 days?

**Tried.** A new Codex session, sandboxed to the worktree: "implement it, other changes have been accepted since it was planned, do not lose anything that was accepted."

**Result (verified).** [a9](../evidence/v1/agents/a9-codex-resume-remember.md)

1. `openspec status` showed `stale` on "Session expiry".
2. It ran the printed `git -C ../team-specs diff 071b982 HEAD -- openspec/specs/auth/spec.md`.
3. It rewrote the delta: 7 days for ordinary sessions, 90 for remembered ones, kept the "less than 7 days" scenario, and added a matching update to "SSO session expiry".
4. It ran `openspec rebase add-remember-me`. The state became `pending`.
5. It implemented and tested the code, and `openspec validate --strict` passed.
6. The store checkout was untouched.

The owner's clone then took the update with `openspec sync`. The final shared spec has seven requirements with SSO, 7 days and 90 days all present.

**Caveat.** The prompt told the agent that other changes had been accepted. A prompt that says only "implement it" was not run. Inference: `status` and `validate` would still show `stale`, since a8 found the moved revision from `status` alone.

## E10. Existing workflows

**Question.** What changes for people who never use `@` deltas?

**Verified.**

- S6 and S7 above.
- The full test suite passes apart from one test that fails only inside this nested worktree checkout. It passes on a clean copy of `main` and on a clean copy with this patch.

**Behavior change (verified).** `archive` now refuses when a requirement a change modifies has changed underneath it. Before, it overwrote. `--skip-specs` and `openspec rebase` are the ways through.

**Open.** How often real projects hit the new refusal. In a project where one person archives changes in order, never.

## Not run

- A hosted Git provider. All "pull requests" were local merges into a bare origin.
- More than one store referenced by one change. The code supports it and a test covers two roots with the same capability name.
- RENAMED and REMOVED across repos with real agents. Covered by logic and by same-root tests only.
- Windows.
