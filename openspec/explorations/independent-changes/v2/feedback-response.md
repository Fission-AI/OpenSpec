# Response to the review of the first prototype

> **Superseded.** This is the second version of the exploration (commit `c16bae51`). The current proposal is [../README.md](../README.md) and the current decisions are in [../decisions.md](../decisions.md). Where this page and those disagree, those are right. Links to scenario outputs resolve to files that were recaptured for the third version; the outputs this page describes are in Git at `c16bae51`.

The first version of [#2346](https://github.com/Fission-AI/OpenSpec/pull/2346) is commit `3a93d032`. This page answers each area of the review. Each section says what was raised, what I checked, what I decided, and what is still open.

The short version: most of the first prototype is gone. What stayed is the one discovery the review asked to keep.

| First prototype | Now |
| --- | --- |
| Delta at `specs/@<store-id>/<capability>/spec.md` | Kept. The name is any entry under `references:`, including a path. |
| `.openspec-base.yaml`, written by `status` and `validate` | Removed. One line at the top of the delta, written by the agent. |
| States `pending`, `accepted`, `stale`, `conflict` | Removed. A report of what one named checkout says. |
| `openspec sync <change>` | Removed. The owner adopts the proposal as an ordinary change in their own root. |
| `openspec rebase <change>` | Removed. The agent edits the first line of the delta. |
| `archive` refuses while an update is pending | Removed. `archive` never blocks and prints what is still open. |
| Guard on same-root changes | Removed. Repo-local output is byte-identical to `main`. |

Evidence paths are relative to this folder. `v1/` holds everything from the first prototype.

## 1. A change needs no writable checkout of the specs it proposes to modify

**Raised.** Keep this, and say clearly what it does and does not replace.

**Checked.** Every scenario script and agent run compares the shared spec repo before and after. Planning, `status`, `validate`, `instructions` and `archive` on the developer's side never write there, including with the checkout made read-only ([s3](../evidence/scenarios/s3-environments.txt)).

**Decided.** Kept, and it is now the whole model: the change carries the proposal, and the owner's side is ordinary work in the owner's repo.

**What it does not replace.** See [section 10](#10-relationship-with-2336).

## 2. What "accepted" means

**Raised.** The first prototype called an update `accepted` when a local checkout's spec matched it. That is not acceptance.

**Checked.** Three reproductions against the first prototype ([p2](../evidence/v1/p2-accepted-without-review.txt)):

1. An owner runs `sync` in the registered checkout and commits nothing. The developer's `status` says `accepted`.
2. The owners reject the update and revert the file. `status` says `pending` again, as if nobody had looked.
3. The owners choose 14 days instead of the proposed 7. `status` says `accepted, team-specs has changed it again since`.

**Decided.** OpenSpec stops claiming anything it cannot know. There are no states. The report names the checkout it read and says what that checkout contains:

```text
auth in team-specs (written against a8a40a3)
  read from your checkout of team-specs at df6f52a, branch accept/shorter-sessions
  ~ Session expiry: in the spec
```

| Fact | Who knows it | Where it shows |
| --- | --- | --- |
| Proposed | The change | The delta exists |
| Applied locally | The checkout | `in the spec`, with `with uncommitted changes` |
| Committed on a branch | The checkout | `in the spec`, with the branch name |
| Merged by the owners | The owner's repo and its host | Not claimed. The reader sees `branch main` and decides. |
| Superseded | Nobody locally | Reads `changed` or `not in the spec`. Not claimed. |
| Rejected | Nobody locally | Not claimed. |

[s2](../evidence/scenarios/s2-timing.txt) step 4 shows the same proposal reading `in the spec` on an unmerged branch and `not in the spec` on `main`.

**Words.** "Accept" and "accepted" are gone from the CLI. The finding words are `in the spec`, `not in the spec`, `changed in the spec since <revision>` and `does not fit the spec`.

**Open.** Rejection and supersession have no record on the developer's side. If that matters, the place for it is a link back from the owner's adopted change ([#2334](https://github.com/Fission-AI/OpenSpec/issues/2334)), not a state.

## 3. Completion, spec updates and history

**Raised.** `archive` should not be held up while another team reviews a spec update, and `--skip-specs` should not be the only way out.

**Checked.** In the first prototype a finished, merged change could not be archived until the shared spec matched ([p3](../evidence/v1/p3-finished-but-cannot-archive.txt)). `--skip-specs` worked, and read as dropping the proposal.

**Decided.** `archive` never blocks on a delta for another root. It applies the change's own deltas as before, then prints what is still open and where it is kept ([s2](../evidence/scenarios/s2-timing.txt) step 5):

```text
This change still proposes updates that are not in the specs they are for:
  auth in team-specs (written against a8a40a3)
    ~ Session expiry: not in the spec
They are kept with the change in openspec/changes/archive/2026-12-03-shorter-sessions.
```

**Why.** This is the split [#1968](https://github.com/Fission-AI/OpenSpec/issues/1968) asks for: "Keep completing a change distinct from accepting individual knowledge updates". It also matches [#2335](https://github.com/Fission-AI/OpenSpec/issues/2335): "Atomic acceptance, not atomic execution". No archive redesign was needed. The archive code is back to `main` plus one note after the move.

**Open.** After archiving, nothing on the developer's side reminds anyone the proposal is still open. That is a deliberate gap: a reminder needs a list of open proposals, which is the status system the issue asked to avoid.

## 4. How a proposed modification is represented

**Raised.** Compare a delta, a full revised spec, a direct edit and a plain description. Consider [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033) and [#2340](https://github.com/Fission-AI/OpenSpec/issues/2340).

**Checked.** Experiment R1. One fixture, four representations, three models, eleven owner-side sessions. The proposal ("remember me", 90 days) was written against a 30-day spec. Before the owner looked, SSO and a 7-day limit were merged. The owner had only their own clone and a branch name on a remote.

| Representation | Sessions | Kept 7 days and SSO | Notes |
| --- | --- | --- | --- |
| Delta with base revision | 3 | 3 of 3 | Each said outright that the proposal was written against an older revision. |
| Delta without base revision | 3 | 3 of 3 | Could not tell whether 30 days was intended. One: "I didn't pick one". |
| Edited copy of the whole spec | 3 | 3 of 3 | Agents noted that taking the file as given would have reverted 7 days and dropped SSO. |
| Prose description | 2 | 2 of 2 | The two agents wrote different normative text. One applied "remember me" to SSO sessions, one did not. |

Ten of the eleven moved the proposal across with ordinary Git. One found the first prototype's `openspec sync`, which was still in the lab build, and it wrote 30 days over the merged 7 with no warning. The agent put 7 back by hand. Transcripts are in [evidence/agents/](../evidence/agents/) (`r1-*`).

**Decided.** Keep the delta, and treat it as one case of a simpler shape:

> A proposed update is a **target** (which root, which spec), a **base** (the revision it was written against) and **content**.

The delta is the content format every root already reads, so adopting a proposal is a folder move. The base is what turns "this disagrees with the spec" into "this was written before the spec changed".

**Same model for direct edits.** If [#2340](https://github.com/Fission-AI/OpenSpec/issues/2340) lands and a root edits specs directly, the content becomes an edited copy and the target and base stay as they are. A delta for the change's own root that carries the first line already gets the same report. That is how the owner's side works after adoption.

**Agent prepares, OpenSpec checks.** The agent writes the delta and the first line. OpenSpec only reads: it compares, and says what changed. This follows the direction in #2033 ("agent-driven spec reconciliation is the better long-term direction") and the request there that the CLI verify against "the appropriate base".

**Open.** The report matches requirements by header, like the merge engine. A renamed header reads as `does not fit the spec`, which is safe and not helpful. Stable requirement IDs ([#2167](https://github.com/Fission-AI/OpenSpec/issues/2167), [#1979](https://github.com/Fission-AI/OpenSpec/issues/1979)) would fix it for both.

## 5. The planning base

**Raised.** The base was recorded late, by read commands, in a separate file. Walk the failure cases.

**Checked.** The late base is a real defect. In [p1](../evidence/v1/p1-baseline-recorded-late.txt) the spec moved between planning and the first `status`. The first prototype recorded the moved spec as the base, called the update `pending`, and `sync` replaced an accepted 7 days with 30.

**Decided.** The base is one line at the top of the delta:

```markdown
<!-- Proposed update to the auth spec in team-specs, written against team-specs@5b5d46aa81454eebbb33332e042ee3736b1b6108 -->
```

`openspec instructions` prints that line with the current revision beside the list of specs, so the agent gets the revision in the same step as it reads the spec. The base text is not copied anywhere. It is read back from the owning repo's Git history with `git show <revision>:<file>`. The idea of rebuilding the base from history instead of storing it comes from the concord proposal in [#1387](https://github.com/Fission-AI/OpenSpec/issues/1387) and the "base revision plus overlay" comment on #2033.

| Scenario from the review | What happens now |
| --- | --- |
| Source unavailable at planning | The agent has no revision to write. `validate` warns that the delta names none. The report still compares with the current spec. |
| Base recorded late by a read command | Cannot happen. Read commands write nothing (tests assert the change folder is unchanged). |
| Base deleted | There is no base file. If the line is removed, `validate` warns. |
| Another modification added to the change | It sits in the same delta under the same line. Nothing to regenerate. |
| Owner has uncommitted changes | The report says `with uncommitted changes`. |
| Another machine | The line travels with the change. The comparison needs that revision in the local checkout. |
| Shallow clone | `Revision 0505b83 is not in your checkout of team-specs (not fetched, or a shallow clone)`. Nothing is guessed. ([s3](../evidence/scenarios/s3-environments.txt) step 2) |
| Concurrent processes | Nothing is written, so nothing can collide. |
| Spec moves between reading it and asking for the revision | Not detected. See below. |

**A changed source is not an invalid proposal.** `changed` is a `validate` warning and never an error. `also changed since <revision>` lists other requirements that moved and produces no warning at all. Only a delta for an undeclared reference is an error.

**Dropped.** The separate file, text copies, the `rebase` command and every automatic write.

**Open.**

- **The read-then-ask race.** If an agent reads the spec, the spec moves, and the agent then asks for the revision, the line names the newer revision and the report cannot tell ([s2](../evidence/scenarios/s2-timing.txt) step 2). The owner's review still shows the real diff. A fix would be for `openspec show` to print the revision with the spec text.
- **Sources with no revision.** A root that is not in Git has nothing to name. The report then compares with the current text only.
- **Squashed or rewritten history.** A base revision that no longer exists reads like the shallow-clone case. TimZander's team hit this in #2033 and stores content hashes for that reason. Hashes can detect a change but cannot show it, so I kept revisions and accept the limit.
- **[#2334](https://github.com/Fission-AI/OpenSpec/issues/2334) source links.** The first line is a link with a revision, in the smallest form that works today. If #2334 defines a link format, this line should become one of those and not a second scheme.

## 6. Acceptance across real teams and repositories

**Raised.** The first prototype's `sync` took a filesystem path. Real owners have a pull request and no shared disk.

**Checked.** In R1 and in the runs for this version, the owner's agent had its own clone of the spec repo and the name of a branch on the code repo's remote. Twelve of thirteen owner-side sessions read the change from that remote with Git. One R1 session found a checkout of the code repo next to the clone in the lab folder and read it from disk.

**Decided.** There is no owner-side command. The handover is the change folder on a branch. The owner adopts it:

1. Fetch the branch.
2. Copy `openspec/changes/<name>/` into their own `openspec/changes/`.
3. Move `specs/@<name>/<capability>/` to `specs/<capability>/` and keep the first line.
4. Run `openspec status --change <name>`, which compares with the base revision in their own history.
5. Review, archive, open a pull request, as for any change of their own.

[s1](../evidence/scenarios/s1-three-changes.txt) does this three times with `git fetch`, `git archive` and `mv`. The sync skill carries one paragraph telling an agent to do the same, and a Claude and a Codex session each followed it from the prompt "Review the proposed spec updates in this PR and prepare them for acceptance" (D3 in [experiments.md](experiments.md)).

| Where the proposal is | Works? |
| --- | --- |
| Local checkout or worktree | Yes. Copy the folder. |
| Remote branch | Yes. Tested. |
| Pull request | Yes, as its branch. `gh pr checkout` or `git fetch origin pull/N/head` are ordinary Git. Not run against a real host. |
| Archived change | Yes. The delta is kept in the archive folder ([s2](../evidence/scenarios/s2-timing.txt) step 5). |
| Revised change | Yes. Fetch again. The first line shows which revision the new version was written against ([s1](../evidence/scenarios/s1-three-changes.txt) step 5). |
| Owner with read-only access to the code repo | Yes. Reading is all they need. |

**Open.** Nothing tells the owners a proposal exists. That is the pull request's job today (a reviewer request, a CODEOWNERS rule on `openspec/changes/**/specs/@team-specs/`). I did not build a notification.

## 7. Stores are not special

**Raised.** The first prototype's `sync` required a store id on the owning root.

**Checked.** I read [#1729](https://github.com/Fission-AI/OpenSpec/issues/1729), [#1992](https://github.com/Fission-AI/OpenSpec/pull/1992) and #2334. #1992 adds path references for ancestors and descendants in 1751 lines and is unmerged. [#2343](https://github.com/Fission-AI/OpenSpec/pull/2343) already uses `{id, path}` entries.

**Decided.** A reference can name a path:

```yaml
references:
  - id: platform
    path: ../../packages/platform
```

The report code takes a root path and never asks how it was found. A path reference uses no registry and no store metadata. [s4](../evidence/scenarios/s4-monorepo.txt) runs the full flow with two `openspec/` folders in one repository, in one pull request.

The owner's side needs no identity at all, because the owner moves the delta into their own `specs/` folder by hand.

**Open.** This is a small subset of #1992 (a few dozen lines in the resolver). If #1992 lands, its resolution replaces mine and the `@<name>` deltas keep working.

## 8. Discoverable history

**Raised.** When the change is archived in the code repo, how does someone in the spec repo find out why a requirement changed?

**Checked.** Because the owner adopts the proposal as a change in their own root, the owner's repo gets its own archived change: proposal, delta, and a line saying where it came from. [s1](../evidence/scenarios/s1-three-changes.txt) step 7:

```text
$ git log --oneline -S"7 days of inactivity." -- openspec/specs/auth/spec.md
dbb929b Accept remember-me from web-app
3497680 Accept shorter-sessions from web-app
$ tail -2 openspec/changes/archive/2026-12-03-shorter-sessions/proposal.md
Source: web-app, branch feature/shorter-sessions, commit 57bda23
```

A fresh agent was asked the question with no hints. The result is in [experiments.md](experiments.md) (D4).

**Decided.** No index, no database, no new artifact. History is where it already is: the owning repo's `changes/archive/`, its Git log, and one `Source:` line pointing at the code repo. This follows the second comment on #2344: "Keep the location of change history separate from accepting spec updates".

**Open.** The `Source:` line is prose. #2334 asks to "derive reverse lookups from recorded links". When links exist, this line should be one. Per-requirement provenance ([#1909](https://github.com/Fission-AI/OpenSpec/issues/1909)) is a separate question that this neither blocks nor answers.

## 9. Are new commands and states necessary?

**Raised.** Challenge `sync`, `rebase`, the base file, the states and the archive restrictions. Avoid Git words.

**Decided.** None of them is necessary.

| First prototype | Needed? | Why not |
| --- | --- | --- |
| `openspec sync` | No | The owner's root already has a workflow for changes. [#1683](https://github.com/Fission-AI/OpenSpec/issues/1683) and [#1813](https://github.com/Fission-AI/OpenSpec/issues/1813) also propose an `openspec sync` with a different meaning. |
| `openspec rebase` | No | It rewrote one file. An edit to one line does the same, and the CLI prints the line. |
| `.openspec-base.yaml` | No | Git history holds the base text. |
| Five states | No | They claimed knowledge OpenSpec does not have. |
| Archive refusals | No | They tied finishing work to another team's review. |

New surface that remains: the `@<name>` folder, the first line, one section in `status` and apply instructions, two `validate` warnings, one note after `archive`, and `path` on a reference. No new command.

## 10. Relationship with #2336

**Raised.** Be willing to conclude that part of [#2336](https://github.com/Fission-AI/OpenSpec/issues/2336) remains valuable.

**Decided.** Part of it does.

| Team shape | What they need | Covered by |
| --- | --- | --- |
| Changes live beside the code, specs are shared | Propose without writing to the spec repo | This work |
| Changes are planned centrally in the store | A writable checkout of the store per worktree | #2336. This work does not help. |

The first version of this proposal recommended not continuing #2336, #2342 and #2343. That was too strong. A team that plans in the store still collides when two worktrees share one registered checkout, and nothing here changes that.

What this work does change for #2336:

- **It is no longer the only answer** to "my change needs to update a shared spec". Teams that do not want a second checkout have a path.
- **The narrow piece is enough.** #2336 says "The primitive is a binding, not another registry". A path reference is that binding for reads. #2343's own sweep found no outside user asking for per-worktree store copies and one asking for changes beside code ([#1714](https://github.com/Fission-AI/OpenSpec/issues/1714) part 2). That suggests building the binding and waiting on the rest.

## 11. Implementation risks

| Risk | Result |
| --- | --- |
| Late baselines | Removed with the base file. |
| False acceptance | Removed with the states. |
| Partial reapply | No apply step exists outside the owner's ordinary `archive`. |
| Concurrent acceptance | Two owners adopting two proposals is two branches in one repo. Git handles it. Each adopted change shows `changed` if the other merged first ([s1](../evidence/scenarios/s1-three-changes.txt) step 4). |
| Older CLIs | Measured with 1.13.2 ([x2](../evidence/scenarios/x2-released-cli.txt)). A delta that modifies a requirement: `archive` aborts. A delta that only adds: `archive` creates a stray `openspec/specs/@team-specs/auth/spec.md` in the code repo. The shared repo is never touched. |
| Unavailable source treated as validated | `validate` warns `Not checked against team-specs` and exits 0. The report says `not compared`. |
| Reuse of the merge engine | The report uses only the delta parser. The engine runs where it always did: the owner's own `archive`. |
| Behavior change for people who do not use this | [s5](../evidence/scenarios/s5-repo-local.txt) run on this branch and on `main` gives identical output. |
| Read commands writing tracked files | None do. Tests compare the change folder and the shared repo before and after. |
| Instructions that depend on a special command | The skills name no new command. Guidance is three short paragraphs: plan beside the code, leave `@<name>` deltas alone, and how an owner adopts one. |

**Still a risk.**

- The owner's `archive` uses the merge engine, which replaces a modified requirement without looking at the base. After adoption, `status` and `validate` warn that the requirement changed, and `archive` still goes through if nobody reads them. Making that a refusal is a one-line policy choice I left to the maintainers, because the review asked not to restrict `archive` further.
- The stray-folder behavior in older CLIs. A minimum-version marker would close it. Not built.

## 12. Validation

See the scenario table in [README.md](README.md#scenarios) and [experiments.md](experiments.md). Every row has a script that builds real repositories, and the rows that involve judgment have agent runs with plain prompts.

## 13. Recommendation

Commit to the direction, not yet to every detail. See [README.md](README.md#recommendation).

## Related directions

The second part of the review asked how this overlaps with other open work. The full table is in [findings.md](findings.md#related-work). The ones that changed the design:

| Issue | What it changed here |
| --- | --- |
| [#1387](https://github.com/Fission-AI/OpenSpec/issues/1387) | Rebuild the base from Git history. This removed the base file. |
| [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033) | Agent reconciles, CLI checks against a base. No new use of the merge engine. |
| [#1968](https://github.com/Fission-AI/OpenSpec/issues/1968), [#2335](https://github.com/Fission-AI/OpenSpec/issues/2335) | Finishing and accepting are separate. This removed the archive refusals. |
| [#1683](https://github.com/Fission-AI/OpenSpec/issues/1683), [#1813](https://github.com/Fission-AI/OpenSpec/issues/1813) | `openspec sync` is already spoken for. One more reason to add no command. |
| [#2341](https://github.com/Fission-AI/OpenSpec/issues/2341) | "Delete unnecessary steps before considering where to move them." The owner-side command was deleted, not moved. |
| [#2334](https://github.com/Fission-AI/OpenSpec/issues/2334) | The first line and the `Source:` line are links in waiting. No competing scheme. |
| [#2289](https://github.com/Fission-AI/OpenSpec/issues/2289), [#1698](https://github.com/Fission-AI/OpenSpec/issues/1698) | A second copy of the apply rules drifts. The report has no apply rules. |
| [#2343](https://github.com/Fission-AI/OpenSpec/pull/2343), [#1992](https://github.com/Fission-AI/OpenSpec/pull/1992) | `{id, path}` references, reused as they are. |
