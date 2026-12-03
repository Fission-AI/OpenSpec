# Independent changes and specs

> **Superseded.** This is the second version of the exploration (commit `c16bae51`). The current proposal is [../README.md](../README.md) and the current decisions are in [../decisions.md](../decisions.md). Where this page and those disagree, those are right. Links to scenario outputs resolve to files that were recaptured for the third version; the outputs this page describes are in Git at `c16bae51`.

Exploration for [#2344](https://github.com/Fission-AI/OpenSpec/issues/2344). This page is the proposal.

- **Second version.** The first version (commit `3a93d032`) was reviewed and most of it was removed. [feedback-response.md](feedback-response.md) answers the review point by point.
- **Evidence.** [findings.md](findings.md), [experiments.md](experiments.md), [evidence/](../evidence/).

## Recommendation

**A change stays beside the code and carries proposed updates to specs it does not own. The owners take them up as an ordinary change in their own repo.**

OpenSpec adds three small things and no command:

1. **An address.** A delta at `specs/@<name>/<capability>/spec.md` is for a spec that `<name>` owns. `<name>` is an entry under `references:`.
2. **A first line.** The delta starts with one line naming the revision it was written against. The agent writes it. `openspec instructions` prints it.
3. **A report.** `openspec status` compares the delta with the owning spec as checked out on this machine, says which checkout it read, and says what changed since that revision. It writes nothing and claims nothing about review or merging.

Everything else is work people and agents already know how to do: a branch, a pull request, a change in the owner's `openspec/` folder.

## The problem

A team keeps shared specs in one repo and code in others. A developer in a code worktree asks their agent to change behavior that a shared spec describes.

Measured on `main` ([evidence](../evidence/scenarios/b1-baseline-today.txt)):

| The developer does | What happens |
| --- | --- |
| Plans beside the code with an `auth` delta | `archive` creates a second, local `auth` spec. The shared spec never hears about it. |
| Does the same with a MODIFIED delta | `archive` aborts: "target spec does not exist". |
| Plans in the store with `--store`, as documented | The plan is written into the one registered checkout of the spec repo. The code worktree carries no plan. Agent sandboxes block the write ([#2343](https://github.com/Fission-AI/OpenSpec/pull/2343)). |
| Two changes modify the same requirement there | The second `archive` silently reverts the first. |

The earlier answer ([#2336](https://github.com/Fission-AI/OpenSpec/issues/2336)) gives each change its own writable checkout of the spec repo. The finding that started this work: for a change that lives beside the code, **no step before the owner's review needs to write to the spec repo.**

## The experience

```mermaid
sequenceDiagram
    participant D as Developer and agent<br/>(code repo worktree)
    participant PR as Code pull request
    participant O as Spec owner and agent<br/>(spec repo clone)
    D->>D: Plan: proposal, tasks, delta at specs/@team-specs/auth
    D->>D: Implement. status shows how the delta compares with the spec
    D->>PR: Push. Code and proposed spec update reviewed together
    D->>D: Archive when the work is done
    PR-->>O: "Review the proposed spec updates in this PR"
    O->>O: Adopt as a change in their own openspec/ folder
    O->>O: status shows what changed since the revision it was written against
    O->>O: Review, archive, pull request, merge
```

```text
web-app worktree (code + plan, one pull request)       team-specs (owned elsewhere)
openspec/changes/add-remember-me/                      openspec/specs/auth/spec.md
  proposal.md  design.md  tasks.md                     openspec/changes/archive/
  specs/@team-specs/auth/spec.md  ── proposes ──▶        2026-12-03-add-remember-me/   (after adoption)
```

**Plan.** The developer says "Propose a change so people can choose Remember me at sign-in". The agent writes the whole change in the code worktree. The delta for the shared spec starts like this:

```markdown
<!-- Proposed update to the auth spec in team-specs, written against team-specs@5b5d46aa81454eebbb33332e042ee3736b1b6108 -->

## MODIFIED Requirements

### Requirement: Session expiry
```

**Implement.** The developer says "Implement this change." Apply instructions include the report, so the agent sees it without being told to look:

```text
Proposed updates to specs another root owns:
  auth in team-specs (written against 5b5d46a)
    read from your checkout of team-specs at 1586ebf, branch main
    ~ Session expiry: changed in the spec since 5b5d46a
    also changed since 5b5d46a: SSO login (added)
Note: The auth spec in team-specs changed since specs/@team-specs/auth/spec.md was written.
      Read the current spec and check the delta still says what this change intends alongside it.
      After updating the delta, set its first line to: <!-- ... team-specs@1586ebf... -->
```

**Review.** The change rides the code pull request. Reviewers see the code and the proposed spec update side by side.

**Finish.** `openspec archive` goes through when the work is done. It applies the change's own deltas, leaves the proposal in the archived folder, and says what is still open.

**Hand over.** The spec owner says "Review the proposed spec updates in this PR and prepare them for acceptance". Their agent fetches the branch, copies the change into the spec repo's `openspec/changes/`, moves `specs/@team-specs/auth` to `specs/auth`, and notes the source in the proposal.

**Adopt.** In the owner's repo it is now an ordinary change. `openspec status` there reads the same first line and compares against the owner's own history. The owner reviews, archives and merges it like any other change. Their repo keeps the archived change, so the reason a requirement changed is recorded where the spec lives.

## What the report says, and what it never says

| Finding | Meaning |
| --- | --- |
| `not in the spec` | The spec does not say this yet. |
| `in the spec` | The spec, in the checkout named on the line above, reads the way the delta proposes. |
| `changed in the spec since <revision>` | The requirement was edited after the delta was written. |
| `does not fit the spec` | The delta cannot apply as written. |
| `also changed since <revision>: ...` | Other requirements of the same spec moved. A prompt to read them. |

The report never says "accepted", "merged" or "rejected". A local checkout cannot know those. It names the revision, the branch and whether there are uncommitted changes, and leaves the conclusion to the reader ([why](feedback-response.md#2-what-accepted-means)).

## Scenarios

Each row has a script in [lab/](../lab/) that builds real Git repositories and prints every command.

| Scenario | Result | Evidence |
| --- | --- | --- |
| Independent changes in separate worktrees | Three changes planned side by side. The spec repo is not written to. | [s1](../evidence/scenarios/s1-three-changes.txt) step 1 |
| Two updates to different requirements | Both land. The second shows `also changed since` and needs no edit. | [s1](../evidence/scenarios/s1-three-changes.txt) step 3 |
| Two updates to the same requirement | The second reads `changed`, for the developer and for the owner. Nothing is overwritten. The author updates the delta and its first line. | [s1](../evidence/scenarios/s1-three-changes.txt) steps 4 and 5 |
| Conflict of meaning across requirements | Not detected by the CLI. `also changed since` points at the other requirement. Agents caught it in every run. | [s1](../evidence/scenarios/s1-three-changes.txt) step 3, [experiments.md](experiments.md) |
| Spec changes between reading it and writing the delta | Detected when the agent writes the revision it read. Not detected if it asks for the revision later. | [s2](../evidence/scenarios/s2-timing.txt) steps 1 and 2 |
| Update prepared but not merged | `in the spec`, labelled with the branch or `with uncommitted changes`. On `main`: `not in the spec`. | [s2](../evidence/scenarios/s2-timing.txt) step 4 |
| Implementation done, spec review outstanding | `archive` goes through and lists what is still open. | [s2](../evidence/scenarios/s2-timing.txt) step 5 |
| Separate developer and owner environments | The owner has their own clone and a branch name. No shared path. | [s1](../evidence/scenarios/s1-three-changes.txt) step 2, agent runs |
| Read-only, shallow or missing source | Read-only: everything works. Shallow: says the revision is not there. Missing: `not compared`, `validate` exits 0. | [s3](../evidence/scenarios/s3-environments.txt) |
| History of a finished change | The owner's repo has its own archived change with a `Source:` line. `git log -S` finds the commits. | [s1](../evidence/scenarios/s1-three-changes.txt) step 7 |
| Monorepo roots | A `path` reference. Proposal and adoption in one pull request. No store. | [s4](../evidence/scenarios/s4-monorepo.txt) |
| Ordinary repo-local project | Output identical to `main`. | [s5](../evidence/scenarios/s5-repo-local.txt) |

## What real agents did

Fresh sessions with plain prompts, on this build, with user-level skills excluded. Details and transcripts are in [experiments.md](experiments.md).

| Step | Prompt | Result |
| --- | --- | --- |
| Plan | "Propose an OpenSpec change so people can choose Remember me at sign-in..." | Claude Opus and Codex wrote the delta at `specs/@team-specs/auth/spec.md` with the right first line. The spec repo was not touched. |
| Implement after the spec moved | "Implement this change." | Both stopped before editing. Both named the 30 to 7 day change and the new SSO rule, and asked what to do. |
| Decide | The developer's answer | Claude updated the delta, added the SSO rule to it, changed the first line to the revision it had just read, and implemented with tests. |
| Owner | "Review the proposed spec updates in this PR and prepare them for acceptance." | Claude Opus and Codex each adopted it as a change in the spec repo from the remote branch, kept the first line, ran `status` and `validate`, and left the policy decisions to the owners. |
| History | "Why does our auth spec say what it says about session expiry...?" | A fresh session found the archived change, who proposed it and why. |

Earlier, eleven owner-side sessions compared four ways of representing a proposal (R1). None overwrote what had been merged.

Three things went wrong on the way and changed the result:

- **Codex first planned in the store**, "where that rule lives". The propose skill gained one sentence, and the next run planned in the worktree.
- **Codex ran the released CLI** from its login shell and saw no report. The runner was fixed and the runs repeated.
- **One R1 session found the first prototype's `sync`** still in the lab build. It wrote 30 days over the merged 7 with no warning.

## What a user has to learn

| Before (first version of this proposal) | Now |
| --- | --- |
| `@<store-id>` deltas | `@<name>` deltas |
| `.openspec-base.yaml` | One first line in the delta |
| `pending`, `accepted`, `stale`, `conflict`, `unavailable` | Four plain findings, no states |
| `openspec sync` | Nothing. The owner runs a change in their own repo. |
| `openspec rebase` | Nothing. Edit the first line. |
| Archive refusals and `--skip-specs` as the way out | Nothing. Archive goes through. |

Compared with [#2336](https://github.com/Fission-AI/OpenSpec/issues/2336), a team that keeps changes beside the code learns no binding, no second checkout and no cleanup step.

## Try it

```bash
pnpm install && pnpm build
```

```bash
OPENSPEC_BIN="$PWD/bin/openspec.js" sh openspec/explorations/independent-changes/lab/s1-three-changes.sh
```

[lab/README.md](../lab/README.md) lists every script. Tests: `pnpm vitest run test/commands/proposed-updates.test.ts` (13 end-to-end cases).

User docs: [Propose an update to a spec another repo owns](../../../docs-lab/multi-repo/stores.md#propose-an-update-to-a-spec-another-repo-owns).

## What existing users see

- **Repo-local projects:** nothing. The scenario output is byte-identical on this branch and on `main`.
- **Central planning in a store:** nothing.
- **Projects with `references:`:** instructions gain one sentence per reference saying where a delta for it goes. Nothing else changes until a change has an `@<name>` delta.
- **Everyone's skills:** the propose, apply, archive and sync skills each gain one short paragraph about deltas for another root.

## How finished this is

| Part | State |
| --- | --- |
| `@<name>` delta addressing and validation | Built and tested. |
| First line and the read-only report in `status`, apply instructions, `validate`, `archive` | Built and tested. Wording is a draft. |
| `path` references | Built as a small subset of [#1992](https://github.com/Fission-AI/OpenSpec/pull/1992). |
| Owner-side adoption | One paragraph in the sync skill. Exercised by scripts and by agents. No command. |
| Pull requests on a real host | Not run. Tested with branches on bare remotes. |

## Limits

- **It compares text, not meaning.** A conflict between two different requirements is for a reader to catch. The report points at what moved.
- **The first line is written by an agent.** If it is missing, `validate` warns and the report cannot show what changed. If the agent reads the spec and asks for the revision later, a change in between is missed.
- **It needs the base revision in the local checkout.** Shallow clones and rewritten history lose the comparison. The report says so.
- **Nothing tells the owners a proposal exists.** That is the pull request's job.
- **Nothing tells the developer the owners said no.** A rejected or superseded proposal looks like one nobody has read.
- **The owner's `archive` still replaces a changed requirement** if the warnings are ignored. That is today's merge behavior.
- **Older CLIs** archive an add-only `@<name>` delta into a stray local folder ([x2](../evidence/scenarios/x2-released-cli.txt)).

## Where this leaves the related work

- **[#2336](https://github.com/Fission-AI/OpenSpec/issues/2336), [#2342](https://github.com/Fission-AI/OpenSpec/pull/2342), [#2343](https://github.com/Fission-AI/OpenSpec/pull/2343):** still needed for teams that plan centrally in the store. Not needed for teams that keep changes beside the code. The first version of this page said to stop them, and that was too strong. I recommend building the narrow binding (a path to a checkout) and waiting for demand on the rest.
- **[#2334](https://github.com/Fission-AI/OpenSpec/issues/2334):** this is slice 5 with one difference. The "reviewable update in the owning root" is an ordinary change there, not a new artifact. The first line and the `Source:` line should become #2334 links when those exist.
- **[#2340](https://github.com/Fission-AI/OpenSpec/issues/2340):** compatible. If a root moves to direct spec edits, the content of a proposal changes from a delta to an edited copy. The address and the first line stay.
- **[#2033](https://github.com/Fission-AI/OpenSpec/issues/2033):** follows it. The agent reconciles, the CLI checks against a base, and the merge engine gets no new caller.
- **[#1992](https://github.com/Fission-AI/OpenSpec/pull/1992):** `path` references here are a subset. Its resolver should replace mine.

## Is this ready to commit to?

**The direction: yes.** Keep changes beside the code, carry the proposal in the change, let the owner adopt it, and have OpenSpec report without claiming. Every scenario in the review holds under it, and it removed more than it added.

**The details: not yet.** Three things should be settled first:

1. Whether the first line should wait for the #2334 link format.
2. Whether `@<name>` inside `specs/` is the right place, given what older CLIs do with it.
3. Whether the owner's `archive` should refuse a requirement that changed since the base, or keep warning.
