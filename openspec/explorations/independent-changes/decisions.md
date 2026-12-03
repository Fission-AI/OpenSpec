# Decisions

The product decisions behind [the proposal](README.md), with the evidence for each and what would change it. [experiments.md](experiments.md) has the runs this page cites.

This page replaces [v2/findings.md](v2/findings.md) and [v2/feedback-response.md](v2/feedback-response.md). Where they disagree with it, this page is right.

## The model

One sentence: **a change says what it wants changed in any spec it can read; specs it owns are updated when it is archived, and specs it doesn't own get a proposed update that travels with the change until the owners edit their spec themselves.**

A proposed update has three parts, and nothing else:

- **Target**: which repo and which spec file.
- **Base**: the revision of that file the author was reading.
- **Content**: the edit, as a delta.

OpenSpec is responsible for three things:

1. **Keep the proposed update with the change**, in a form a person can read without OpenSpec.
2. **Say what is true right now**: whether the spec already says it, and what changed since the base.
3. **Refuse to write over spec text the author never saw.**

Everything else belongs to someone else:

| Job | Whose |
| --- | --- |
| Telling the owners, review, approval, merge | Git and the review tool |
| Whether two requirements now contradict each other | The agent and the person |
| Whether to accept, reword or decline | The owners |
| Which checkout a reference points at | Stores and references, unchanged |

## What changed from the second version

| Second version | Now | Why |
| --- | --- | --- |
| The file lives at `specs/@<name>/<capability>/spec.md`. | It lives at `spec-updates/<name>/<capability>/spec.md`. | The released CLI created a stray local spec from the old path. It ignores the new one ([P1](experiments.md#p1-where-can-the-file-live)). |
| The merge engine and the validator know about `@` folders. | The merge engine is identical to `main`. The validator has one new optional argument. | Nothing under `specs/` means anything new, so nothing there needs special handling. |
| Owners adopt the update as a change in their repo. | Owners edit their spec. A change is optional. | 5 of 5 owner sessions edited directly, kept everything, and left a usable history ([E2](experiments.md#e2-review-the-proposed-updates-in-this-pr), [E3](experiments.md#e3-why-does-this-requirement-cover-warp-and-who-asked-for-it)). |
| Every check is advisory. | Planning and implementing are advisory. `openspec archive` refuses one specific overwrite. | Without it, archive replaced a newer decision and reported success ([s8](evidence/scenarios/s8-safety.txt)). |
| A revision the checkout lacks still gets "in the spec / not in the spec" results. | Nothing is compared. | The same symptom means the name now points at a different repo ([s7](evidence/scenarios/s7-identity.txt)). |
| After archive, the open update is mentioned once. | `openspec list` shows it on every run. | Archiving must not hide unfinished work ([s6](evidence/scenarios/s6-lifecycle.txt)). |
| Validate checks the update against the owners' current spec and can fail. | Validate checks structure only. Fit is a warning. | Another team's merge must not turn this repo's CI red. |
| The first line reads `...the auth spec in team-specs, written against team-specs@<rev>`. | It reads `...openspec/specs/auth/spec.md in team-specs, written against revision <rev>`. | It now names the file, so it reads correctly outside the workspace that wrote it. |
| The read command reads the working tree. | The read command is `git show <rev>:<file>` with the same revision the first line records. | The text read and the revision recorded can no longer drift apart. |

## Assumptions the third round disproved

1. **"The owners need a change of their own to keep the history."** They don't. A commit message that names the source was enough for two fresh sessions to reconstruct why, who and what was declined.
2. **"A delta under `specs/` is safe as long as its folder has a special name."** The released CLI treats any `specs/**/spec.md` as a local delta.
3. **"The report is what makes agents notice a changed spec."** Stronger models noticed with today's build. The report matters for weaker models and for people, and only when the session runs OpenSpec at all.
4. **"A session asked to implement will run the implementation step."** Three of five weaker-model sessions edited the code without calling OpenSpec once.
5. **"Checking a proposed update against the owners' spec is always helpful."** As an error it made the developer's repo fail validation because of someone else's merge.
6. **"Adoption is the common path and partial acceptance is the edge case."** Four of five owner sessions declined part of the update.

## Decision 1: the proposed update stays in the originating change

**Need.** A developer who can't write to the shared repo still has to say what they want changed, and that has to reach review together with the code that depends on it.

**Decision.** The update is a file in the change. No command copies it anywhere.

**Alternatives.**

- *Plan in the shared repo* (today, with a store). Needs write access, and separates the plan from the code.
- *Restate the spec locally* (today, without a store). Archive forks the spec. Confirmed in [E4](experiments.md#e4-propose-this-change).
- *A patch file.* Rejected in the first round: a Git patch breaks on any nearby edit and says nothing about intent ([x1](evidence/scenarios/x1-git-patch-alternative.txt)).
- *A queue or inbox in the shared repo.* Needs write access to the shared repo, which is the thing the developer lacks.

**Evidence.** Tests and scripts s1 to s8: the shared repo's working tree is unchanged after plan, status, validate and archive, including with a read-only checkout.

**Strongest counter-argument.** The owners have to go and look in someone else's repo. Nothing arrives in theirs.

**Trade-off accepted.** Discovery by the owners is left to the pull request and whatever the team already uses to ask for review. OpenSpec sends nothing.

**Flips if.** Teams report that proposed updates sit unseen because no one asks for review. The next step would be a read-only way for owners to list what other repos propose to them, not a queue.

## Decision 2: the file lives outside `specs/`

**Need.** People run mixed CLI versions. An older CLI or an older skill must not turn a proposed update into a local spec.

**Decision.** `openspec/changes/<name>/spec-updates/<reference>/<capability>/spec.md`.

**Alternatives.** See [P1](experiments.md#p1-where-can-the-file-live). The two layouts under `specs/` either created a stray spec or produced advice that leads to one.

**Evidence.** [x2](evidence/scenarios/x2-released-cli.txt): the released CLI archives all three kinds of change and writes nothing outside the local delta. [E5](experiments.md#e5-archive-this-change-with-the-released-cli-and-released-skills): released skills stopped and asked.

**Strongest counter-argument.** A second folder is one more thing to learn, and the schema's `specs` step doesn't describe it by path.

**Trade-off accepted.** On an old CLI, a change that carries only a proposed update shows its specs step as not done and fails `validate`. That is a loud, harmless failure. The current CLI counts the proposed update as the change's spec work.

**Flips if.** [#2340](https://github.com/Fission-AI/OpenSpec/issues/2340) changes what a change's own `specs/` folder holds. The folder name should then be chosen together with that.

## Decision 3: the content is still a delta

**Need.** A reviewer has to see what the developer wants changed. An owner has to be able to take part of it.

**Decision.** Keep the delta format for the content. Keep the target and base in a first line that does not depend on the format.

**Alternatives.**

- *A full edited copy of the spec plus the base revision*, as [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033) and #2340 explore. Better for three-way comparison. Worse in a code-repo pull request today, where a reviewer would see a whole spec as a new file and not what changed.
- *Prose.* Worked for owners in the second round (R1). It can't be validated or compared.

**Evidence.** R1 in the second round: owner sessions succeeded with all four representations when a base was present. In the real-history fixture the delta's known weakness showed up exactly as #2033 describes: `MODIFIED` replaces a whole requirement, so a stale one deletes someone else's scenario. Every owner session caught it from the base revision.

**Strongest counter-argument.** This proposal builds on a format the project may be moving away from, and the loss it guards against is caused by that format.

**Trade-off accepted.** The delta is today's contract for every other part of OpenSpec. Introducing a second content format only for cross-repo updates would be two models.

**Flips if.** #2340 lands an edited-document form for ordinary changes. A proposed update should then use the same form. The folder, the first line, the report and the archive check all carry over, because none of them depends on delta syntax beyond naming requirements.

## Decision 4: the first line records the file and the revision

**Need.** A file read later, by someone else, on another machine, has to say what it is for and what its author was looking at.

**Decision.** One comment line: the spec's path inside its repo, the reference name, and the revision.

```markdown
<!-- Proposed update to openspec/specs/auth/spec.md in team-specs, written against revision 6683cb5d0c1f... -->
```

**The four things it keeps apart.**

| Thing | Where it lives | What happens when it changes |
| --- | --- | --- |
| Which repo, as named in this workspace | The folder name, and `references:` in config | A renamed or removed reference is a validation error. The update is never matched to another name. |
| Where that repo is on this machine | Store registry or a `path` reference | The report names the checkout it read. |
| Which file in that repo | The path on the first line | A moved or deleted spec is reported as moved or removed. |
| Which content | The revision on the first line | If the checkout doesn't have that revision, nothing is compared. |

The revision does two jobs. It is the base for "what changed since", and it is the only portable evidence of which repo was meant: a commit either exists in a repository's history or it doesn't.

**Alternatives.**

- *A content hash.* Survives rewritten history and works without Git, but can't be turned back into text, so "what changed" becomes "something changed".
- *A stored copy of the base file* (the first version did this). Always available, but it is a second copy to keep honest, and it was the source of the first version's defects.
- *Structured metadata in `.openspec.yaml`.* Machine-friendly, but it separates the fact from the file, and older tools warn about unknown keys.

**Evidence.** [E2](experiments.md#e2-review-the-proposed-updates-in-this-pr): 5 of 5 owner sessions, one of them with no knowledge of this feature, read the revision from the line and used it. [s7](evidence/scenarios/s7-identity.txt) and tests cover rename, repoint, move and same-named specs.

**Strongest counter-argument.** A comment is a convention, not a schema. An agent can leave it out or get it wrong.

**Trade-off accepted.** A missing line is a warning, and the report then says it can only show the present. OpenSpec never writes or rewrites the line itself, because a revision added afterwards would be a guess presented as a record.

**Relation to [#2334](https://github.com/Fission-AI/OpenSpec/issues/2334).** That issue sketches a link with `source`, `path` and `revision`. The line carries the same three facts under the same names. It is one link kind, written where it is used, and it can become a #2334 link without changing what it means.

**Flips if.** #2334 settles a link syntax. The line should then be that syntax.

## Decision 5: what the base can and cannot say

**Need.** Nobody should be told "nothing changed" when the tool can't know.

**Decision.** Four cases, each reported differently.

| Case | When | What the report says |
| --- | --- | --- |
| **Known** | The line names a revision the checkout has. | Each requirement: in the spec, not in the spec, changed since, or does not fit. Plus what else changed. |
| **Present only** | No line, or the shared repo is not a Git repo. | What the spec says now, and that changes since can't be shown. |
| **Unknowable here** | The line names a revision the checkout lacks. | Not compared, with the two possible reasons. |
| **Unreachable** | The shared repo isn't on this machine. | Not compared. A warning, never a failure. |

**The race between reading and recording.** `openspec instructions` prints the first line and a read command pinned to the same revision (`git show <revision>:<file>`). An agent that uses both cannot record a revision other than the one it read. Planning sessions used the pinned command in 4 of 4 correct runs ([E4](experiments.md#e4-propose-this-change)).

**What is not guaranteed.**

- An agent can read the working tree and write the line anyway. [s2](evidence/scenarios/s2-timing.txt) step 2 shows this: the report then can't tell.
- An agent can update the revision without rereading the spec. The change to the first line is visible in the diff, and nothing more.
- Different requirements in one file can't have different bases. One file, one revision.
- Uncommitted edits in the shared checkout are never the base. The report labels a checkout that has them.

**Strongest counter-argument.** The record is only as honest as the agent that wrote it.

**Flips if.** Agents are seen recording the wrong revision in practice. The fix would be a command that writes the file's first line and prints the spec in one step.

## Decision 6: the owners edit their spec; a change of their own is optional

**Need.** One model that works when the same person owns both sides, when two teams do, and when the owners want to do more work of their own first.

**Decision.** Taking up a proposed update is an ordinary edit to the owning spec, made by someone who can write there, through that repo's normal review, with the source named in the commit or pull request. Wrapping it in a change is the owners' choice.

| Situation | What happens |
| --- | --- |
| Same developer owns both repos | They edit the spec themselves and cite their own change. |
| Two teams | The owners read the pull request and edit their spec. |
| Two `openspec/` folders in one monorepo, reviewed together | The spec edit goes in the same pull request. The report then says "in the spec". |
| A central planning repo | The change lives there and changes its specs directly. This proposal isn't involved. |
| One change proposes to several owners | One folder per owner. Each owner finds their files by the revision on the first line. |
| The owners need more decisions or tasks first | They create a change, copy the file into its `specs/` folder, and keep the first line. |

There are no modes. In every row the developer's side is identical, and the owners do what they would do for any spec edit.

**Alternatives.**

- *Require an owner-side change* (second version). Duplicates proposal and tasks, and no session chose it unprompted.
- *A command that applies the update in the owners' repo.* The first version's `sync` did this. In R1 one session used it and it overwrote a newer decision.

**Evidence.** [E2](experiments.md#e2-review-the-proposed-updates-in-this-pr) and [E3](experiments.md#e3-why-does-this-requirement-cover-warp-and-who-asked-for-it).

**Strongest counter-argument.** A direct edit skips the owners' own OpenSpec record. Their archive has no entry for why the spec changed.

**Trade-off accepted.** The why lives in the originating change, and the commit points at it. That link breaks if the originating repo disappears or the change was never merged. The owners can copy the proposal into their commit message or create a change when that matters to them.

**Flips if.** Owners report that commit messages are not enough, for example for audit. [#1909](https://github.com/Fission-AI/OpenSpec/issues/1909)'s per-requirement source line would then be the place to record the originating change.

## Decision 7: advisory until something writes a spec

**Need.** Planning and implementing must never be blocked by another team. But an outdated proposal must not silently replace newer text.

**Decision.** Two tiers.

- **Advisory.** `status`, `validate`, `instructions apply`, and the note after `archive` on the developer's side. They report and never fail because of another repo's state.
- **Protective.** `openspec archive` in the repo that owns the spec. If a delta records a revision, and a requirement it modifies changed after that revision, or that revision isn't in the repository, archive refuses and changes nothing.

To proceed, the owner reviews the delta against the current spec and sets the first line to the revision they reviewed against. The act is deliberate and visible in the diff.

**What each write path is protected by.**

| Write | Protection |
| --- | --- |
| Developer's `archive` | Never applies a proposed update. Structural, not an instruction. |
| Any command, to a referenced repo | No command writes there. |
| Owner's `archive` of a delta with a revision line | Refused when the requirement changed or the revision is unknown. Tested. |
| Owner's direct edit | Git: review, and a merge conflict when two edits collide ([s8](evidence/scenarios/s8-safety.txt) step 5). |
| Owner's agent merging by hand | Instructions only. See below. |
| Owner's `archive` of a delta with no revision line | None. This is today's behavior for every delta. |
| An older CLI in the owners' repo | None. It doesn't know about the line. |

**Specific cases asked about.**

- *Source changes after review, before application.* The archive check runs at application time, against the spec as it is then.
- *Concurrent owner updates.* Direct edits collide in Git, as any two edits to one file do.
- *Base missing at application.* Refused.
- *Applying another owner's updates.* An owner picks files by the revision on the first line, which exists only in their repo. This is an instruction to agents, backed by the archive check when the revision is unknown.
- *Re-applying something already taken.* The report says "in the spec". Re-archiving an identical `MODIFIED` is a no-op. An `ADDED` that already exists is refused by the existing merge.
- *A rename, deletion or partial update destroying unrelated text.* The existing scenario-loss and merge checks still run. The archive check adds the stale-base case.
- *An unavailable source shown as validated.* It is shown as "not compared", with a warning.
- *An error after the archive completed.* The note after archive can no longer fail the command.

**Strongest counter-argument.** The owners' most likely path, a direct edit by an agent, is protected only by the agent reading carefully.

**Evidence on that path.** 16 owner sessions across two rounds, three models and four representations. All 16 ended with the newer text in place. One of them got there only after a since-removed command had overwritten it mid-session and the agent put it back, so that one counts as a failure of the removed command, not as a success.

**Trade-off accepted.** No gate on direct edits. A gate there would need OpenSpec to sit between an owner and their own files.

**Flips if.** A direct edit is seen to drop newer text when a base revision was present. #2033's "verify that the accepted result matches the reviewed edits" would be the right mechanism, and it belongs to that work.

## Decision 8: nothing is stored about a proposed update's fate

**Need.** Weeks later, both sides should be able to tell what happened, without having remembered anything.

**Decision.** No status, no queue. An update is open while its file exists and the spec doesn't say what it says. `openspec list` works that out on every run, from active and archived changes.

| Question | Answer |
| --- | --- |
| Is it still visible after archive? | Yes. `list` reads archived changes too. |
| After the branch is deleted? | Yes, if the change was merged. If the branch was deleted unmerged, the proposal is gone, as any unmerged work is. |
| Revised after review began? | The file changes in a new commit. Reviewers see the diff in the pull request. |
| Which revision did the owners review? | The commit they cite. OpenSpec doesn't record it. |
| Handed over more than once? | Nothing is handed over. The owners read the file where it is. |
| Partly taken? | `list` names the requirements still open. |
| Declined or replaced? | The owners say so in their commit or review. The developer removes that part of the file. Git keeps what it said. |
| Declined versus not yet looked at? | OpenSpec can't tell them apart. Both show as open. |
| Several open at once? | Each is listed with its file. |

**Evidence.** [s6](evidence/scenarios/s6-lifecycle.txt), the archive test, and [E6](experiments.md#e6-what-openspec-work-is-still-open-in-this-repo).

**Strongest counter-argument.** "Declined" and "not reviewed" look the same until the developer acts. A declined update stays on the list until someone edits the archived file, and editing an archive feels wrong.

**Trade-off accepted.** The list shows a difference between two files, which is all a local checkout can know. Clearing a line is a one-line edit with a commit message that says why.

**Flips if.** Teams want to keep a declined proposal on file without it showing as open. A single word in the first line (for example "withdrawn") would do it. That is the smallest amount of state that would solve it, and it was not added without a demonstrated need.

## Decision 9: independence, stated as guarantees

**Guaranteed.**

- Code can be planned, implemented, merged and archived whatever the owners do.
- The shared spec changes only by the owners' own action.
- Each side can always see the difference between what was proposed and what the spec says.

**Not guaranteed.**

- That the code and the spec agree at any moment.
- That the owners ever look.
- Any merge order.

| What happens | What each side sees |
| --- | --- |
| Spec accepted first | Report: "in the spec". Nothing to do. |
| Code merged first | Archive goes through. `list` shows the update as open. |
| Owners ask for a revision | In pull request review. The developer edits the file. |
| Owners take part of it | `list` names what is left. |
| Several owners decide differently | One folder per owner, reported separately. |
| Behavior changes after code review | The developer edits the file. A later owner edit reads the newer file. |
| An accepted update is reverted | `list` shows it as open again. |
| Another app relies on the old spec | Not visible to OpenSpec. The owners' review is where that is raised. |
| The change is abandoned after part was taken | The spec keeps what the owners took. That was their decision, in their repo. |

This follows [#2335](https://github.com/Fission-AI/OpenSpec/issues/2335)'s line between executing work and accepting it, and [#1968](https://github.com/Fission-AI/OpenSpec/issues/1968)'s line between completing a change and accepting a knowledge update. Completing the change is the developer's archive. Accepting the update is the owners' edit. Neither waits for the other.

## Decision 10: references by path stay in, pending #1992

**Need.** Two `openspec/` folders in one repo, with no store.

**Decision.** A reference can be `{ id, path }`. It is resolved in place.

**Strongest counter-argument.** [#1992](https://github.com/Fission-AI/OpenSpec/pull/1992) proposes path references with a different shape: no id, and only ancestors or descendants. Two shapes for one idea is worse than either.

**Trade-off accepted.** The prototype needs some way to name a folder, and the `id` is what the `spec-updates/<name>/` folder is called. This is the part of the prototype most likely to be replaced.

**Flips if.** #1992 lands. Use its shape, and derive the folder name from it.

## The scenarios, classified

| Scenario | Result | Basis |
| --- | --- | --- |
| Independent work without a writable shared checkout | **Demonstrated and sufficient** | s3, tests, E4 |
| Repo-local OpenSpec unchanged | **Demonstrated and sufficient** | s5: output identical to `main`. Full suite passes. |
| Shared spec changes during planning | **Demonstrated, needs refinement** | The pinned read command closes the race when used. An agent can still read the working tree (s2 step 2). |
| Shared spec changes during implementation | **Demonstrated, needs refinement** | Every session that ran the apply step paused. Three weaker-model sessions never ran it and missed the change. |
| Non-overlapping modifications | **Demonstrated and sufficient** | s1 step 3, tests |
| Overlapping modifications | **Demonstrated and sufficient** | s1 step 4, s8, E1, E2 |
| Semantic conflict across requirements | **Supported through existing tools** | The report lists what else changed. Judging meaning is left to the reader (s1 step 3). |
| Several spec owners, each seeing only theirs | **Demonstrated, needs refinement** | s7 for reporting. Owners selecting their files by revision is an instruction that no agent session exercised with two owners. |
| Developer and owners on separate machines | **Demonstrated and sufficient** | s6, E2, E3: separate clones joined only by Git remotes. |
| Same owner across connected roots, no duplicate planning | **Demonstrated and sufficient** | s4. The path-reference shape is provisional (Decision 10). |
| Implementation done while spec review is outstanding | **Demonstrated and sufficient** | s2 step 5, s6, tests |
| Owners reject or modify the update | **Demonstrated and sufficient** | s6, E2 (4 of 5 sessions took part), E6 |
| Update revised or reviewed again | **Supported through existing tools** | Git and pull request review. Scripted in s1 step 5. No agent session. |
| Missing or unreliable base | **Demonstrated and sufficient** | Tests, s2 step 3, s3, s7 |
| Application against a changed spec can't silently overwrite | **Demonstrated, needs refinement** | Enforced for `archive` with a revision line (s8, tests). A direct edit relies on the agent and on review. |
| Older CLI and skills can't silently create local specs | **Demonstrated and sufficient** | P1, x2, E5 |
| Historical investigation | **Demonstrated, needs refinement** | E3, s6. Works while the originating repo is reachable and the change was merged. |
| Centralized planning | **Supported through existing tools** | Stores are unchanged. No new test, because nothing new is involved. |

No scenario is classed as out of scope or still uncertain. The four "needs refinement" rows are the honest gaps.

## How it generalizes

| Setup | What the developer does | What is new |
| --- | --- | --- |
| Single repo | Nothing different. | Nothing. |
| Shared spec repo | Change in the code repo, with `spec-updates/`. | The folder, the report, `list`. |
| Connected roots in a monorepo | Same, with a path reference. | The path reference. |
| Several independently owned spec repos | One folder per owner. | Nothing more. |
| Central planning repo | Change in the store, as today. | Nothing. |
| Several code repos implementing one change | The change lives in a store, or each repo has its own. Each can carry a proposed update. | Nothing more. Coordinating the repos is [#2335](https://github.com/Fission-AI/OpenSpec/issues/2335)'s subject. |
| Non-Git or unavailable sources | Same file, no revision. | The report says it can only show the present. |

**On [#2336](https://github.com/Fission-AI/OpenSpec/issues/2336).** Central planning stays a supported workflow and nothing here removes it. What this work no longer needs from #2336 is a way to write to the store from a feature worktree, because the developer no longer writes to the store. The smallest capability still needed is the one #2336 names itself: resolving a store id to the right checkout for the current worktree. That would let the report read the owners' branch a developer cares about, and would let a central-planning team isolate a change. It is independent of this work and should not be merged into it.

## Evidence, by kind

| Kind | What |
| --- | --- |
| **Reproducible tests** | 19 end-to-end cases. Full suite: 6,670 pass, 1 fails locally in unrelated code and passes in CI. |
| **Reproducible scripts** | s1 to s8, x2, and the layout probe. |
| **Agent experiments** | 33 sessions this round (3 of them on a hosted pull request), 21 in the second round. Single runs unless stated. |
| **Inferred** | That the owners' review tool is where disagreement is settled. That commit messages are enough history for most teams. |
| **Assumed, not validated** | That teams will ask the owners for review without a prompt from OpenSpec. That `list` is fast enough on very large archives. |
| **Known limits, accepted** | Shallow clones and rewritten history lose the base. Declined and unreviewed look the same. Direct edits are not gated. |
| **Not done** | A hosted pull request with more than one account. Windows. A non-Git shared repo with an agent. |

## Confidence

| Decision | Confidence | Why not higher |
| --- | --- | --- |
| 1. Stays in the originating change | High | Owner discovery is untested with real teams. |
| 2. Outside `specs/` | High | The folder name could change with #2340. |
| 3. Still a delta | Medium | Depends on #2340 and #2033. |
| 4. First line with file and revision | High | A convention agents can omit. Syntax may follow #2334. |
| 5. Four base cases | High | The record depends on the agent's honesty. |
| 6. Owners edit directly | High | 5 sessions, one fixture. No real team. |
| 7. Advisory, with one protective check | Medium | The direct-edit path has no mechanism behind it. |
| 8. Nothing stored | Medium | Declined and unreviewed are indistinguishable. |
| 9. Independence | High | Follows from 1, 6 and 8. |
| 10. Path references | Low | Likely replaced by #1992's shape. |

## What is left

### Before committing to the direction

Nothing that needs more building. Two things need a maintainer's call:

1. **Is "the owners edit their spec, and a change is optional" acceptable as the model?** It removes the owner-side OpenSpec record that the second version had.
2. **Is a derived list, with no stored status, enough?** It can't tell "declined" from "not yet reviewed".

### Before shipping

1. **A hosted trial with two people.** [E7](experiments.md#e7-the-same-review-on-a-hosted-pull-request) ran the owner review on a real pull request with one account, and 3 of 3 sessions kept everything. Review comments, a second reviewer and required reviews are still untried.
2. **Settle the path-reference shape with #1992.**
3. **Decide whether the weaker-model miss is acceptable.** Three of five sessions implemented without running OpenSpec. The cost is late news, not a wrong spec. A fix would have to live outside the CLI, for example in the project's agent instructions.
4. **Run the scripts on Windows.**
5. **Time `openspec list` on a repo with thousands of archived changes.**
6. **A changeset and release notes**, with the experimental label kept.

### Independent follow-ups

- A way for owners to list what other repos propose to their specs, if discovery turns out to be a problem.
- Reading the owners' branch for the current worktree (#2336's contextual resolution).
- Using #2334's link syntax for the first line once it exists.
- Using #2340's edited-document form for the content once it exists.
- Recording the originating change per requirement (#1909), if owners want more than a commit message.

### Things OpenSpec should not solve

- Notifying owners, assigning reviewers, or tracking approval.
- Enforcing a merge order or making two repos change together.
- Deciding whether two requirements contradict each other.
- Cloning, fetching or pulling a referenced repo.
- Hosting a history service, an index, or a queue of proposals.

## Related issues and pull requests

None of these should be closed or merged into this work on the strength of this exploration.

| Item | Implication |
| --- | --- |
| [#2344](https://github.com/Fission-AI/OpenSpec/issues/2344) | This is its proposed answer. |
| [#2336](https://github.com/Fission-AI/OpenSpec/issues/2336) | Still valid for central planning. Its "write to a store from a feature worktree" motivation is weaker if this ships. Contextual checkout resolution remains useful on its own. |
| [#2342](https://github.com/Fission-AI/OpenSpec/pull/2342), [#2343](https://github.com/Fission-AI/OpenSpec/pull/2343) | Two answers to worktrees sharing one store checkout. This work takes no side and uses whatever checkout the reference resolves to. |
| [#2334](https://github.com/Fission-AI/OpenSpec/issues/2334) | This is a first practical instance of its slice 5 and of one link kind. It uses the same three fields. It adds no source registry. |
| [#2335](https://github.com/Fission-AI/OpenSpec/issues/2335) | Compatible. This is the "accepting a requirement is separate from completing work" line, for the cross-repo case. |
| [#2340](https://github.com/Fission-AI/OpenSpec/issues/2340), [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033) | The content format should follow them. The real-history fixture is a concrete case of the whole-block loss they describe, and of a base revision catching it. |
| [#1968](https://github.com/Fission-AI/OpenSpec/issues/1968) | Answers its open question "what happens when specs live in a separate repo" for specs. |
| [#1992](https://github.com/Fission-AI/OpenSpec/pull/1992) | Should decide the path-reference shape. |
| [#1950](https://github.com/Fission-AI/OpenSpec/issues/1950) | Project-scoped store resolution would make reference names more stable across machines. Independent. |
| [#2167](https://github.com/Fission-AI/OpenSpec/issues/2167) | Requirement IDs would make "the same requirement" survive a rename. The report matches by name today. |
| [#1909](https://github.com/Fission-AI/OpenSpec/issues/1909), [#2323](https://github.com/Fission-AI/OpenSpec/issues/2323) | This work follows #2323's preference for existing revisions and pull requests over a new store. #1909's source line is the natural next step if more is wanted. |
| [#2341](https://github.com/Fission-AI/OpenSpec/issues/2341) | Followed. Four skills gain one short paragraph each. The owner-side guidance is one more paragraph, in the sync skill only. |
| [#1387](https://github.com/Fission-AI/OpenSpec/issues/1387) | Two changes edit one spec and the second overwrites the first. The archive check stops that for a delta that records a revision. It does nothing for deltas that don't, so the issue stays open. |
| [#1460](https://github.com/Fission-AI/OpenSpec/issues/1460) | Same split of work: OpenSpec owns the checks, the agent owns the judgment. Independent. |
| [#2289](https://github.com/Fission-AI/OpenSpec/issues/2289) | The sync skill and the CLI treat one delta differently. This work adds no third behavior on the owners' side. Independent. |
