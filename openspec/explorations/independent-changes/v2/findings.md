# Findings and decisions

> **Superseded.** This is the second version of the exploration (commit `c16bae51`). The current proposal is [../README.md](../README.md) and the current decisions are in [../decisions.md](../decisions.md). Where this page and those disagree, those are right. Links to scenario outputs resolve to files that were recaptured for the third version; the outputs this page describes are in Git at `c16bae51`.

Research notes behind [README.md](README.md). Experiments are in [experiments.md](experiments.md). The first version of this page is [v1/findings.md](../v1/findings.md).

## What a change needs from the spec repo

This table is from the first round and still holds. It is the one finding the review asked to keep.

| Step | What the change needs | Needs a checkout it can write to? |
| --- | --- | --- |
| Plan | Read the current spec | No. `references:` gives read access. |
| Plan | Somewhere to write the proposed update | No. The change folder is right there. |
| Implement | Know if the spec moved | No. Read access and the revision it was written against. |
| Review | Show code and spec update together | No. Both are in the code pull request. |
| Finish | Archive the work | No. |
| Accept | Write the owning spec | Yes, once, by someone who owns it, in their own repo. |

## What the first round got wrong

| First-round conclusion | Status | What replaced it |
| --- | --- | --- |
| A change needs no writable checkout of the specs it proposes to modify | **Holds** | |
| Address the owner in the delta path | **Holds** | The name is now any reference, including a path. |
| Git patches conflict on independent additions (E2) | **Holds** | |
| Guidance in CLI output reaches agents, guidance only in skills may not (E5, E7) | **Holds** | The base line and the report are both printed by the CLI. |
| Store the planning base as text in `.openspec-base.yaml` | **Superseded** | A revision in the delta's first line. Text comes from Git history. |
| Record the base on the first `status` or `validate` | **Wrong** | It recorded a spec that had already moved ([p1](../evidence/v1/p1-baseline-recorded-late.txt)). |
| Compute `accepted` from the local checkout | **Wrong** | Uncommitted, rejected and superseded updates all misread ([p2](../evidence/v1/p2-accepted-without-review.txt)). |
| The owner pulls with `openspec sync <path>` | **Superseded** | The owner adopts the proposal as their own change. No command. |
| `archive` waits until shared updates are accepted | **Wrong** | Finished work could not be archived ([p3](../evidence/v1/p3-finished-but-cannot-archive.txt)). |
| The same guard for same-root changes | **Superseded** | Repo-local behavior is untouched. A local delta gets the report only if it carries the first line. |
| Stop #2336, #2342 and #2343 | **Too strong** | They still serve teams that plan in the store. |
| "Accepted earlier" from `git log -S` | **Superseded** | Nothing claims acceptance, so nothing needs it. |

## Decisions in this version

### 1. The owner adopts the proposal as an ordinary change

The alternative was any command that writes a proposal into the owning spec from outside (`sync` in the first round, `archive --to` before it).

- In experiment R1, ten of eleven owner-side sessions handled a proposal from a remote branch without any such command. Several adopted it as a local change without being told to. The one session that did use the first prototype's `sync` had 7 days overwritten by it.
- The owner's root already has a workflow for a change. Reusing it means review, validation, archive and history all work the way the owners already know.
- [#2334](https://github.com/Fission-AI/OpenSpec/issues/2334) says "Avoid an `archive --to` shortcut" and "Reading a source must not imply permission to write it". This keeps both.
- The owner's repo ends up with its own archived change, which answers the history question for free.

### 2. The base is a revision, written in the delta

Rejected: a separate file. It was written late, it needed a command to refresh, and read commands had to write it.

Rejected: content hashes ([#2033](https://github.com/Fission-AI/OpenSpec/issues/2033), TimZander). They survive squashed history, and they cannot show what changed.

Rejected: no base at all. In R1 the sessions without a base still kept what was merged, but could not say whether the proposal's older numbers were intended.

The revision is one line, it travels with the change, and Git already stores the text it points at.

### 3. Report, never state

OpenSpec says what one named checkout contains. It does not say accepted, pending, stale or rejected. See [feedback-response.md](feedback-response.md#2-what-accepted-means).

### 4. Archive is about the work

`archive` applies the change's own deltas and never looks at a delta for another root, except to list what is still open. See [feedback-response.md](feedback-response.md#3-completion-spec-updates-and-history).

### 5. A reference can be a path

The owning root is "an entry under `references:`". A store id and a relative path both work. Nothing about the proposal flow depends on stores. See [feedback-response.md](feedback-response.md#7-stores-are-not-special).

### 6. Put the prompt where the agent acts

Two placements changed in this round (D1 and D2 in [experiments.md](experiments.md)):

- **Planning.** Codex started in the store, "where that rule lives", before any instruction told it where a delta for a referenced spec goes. The propose skill now says a store under `references:` is context, not where the change goes.
- **Implementing.** When a spec changed, the apply `instruction` field itself now starts with "Before implementing: the auth spec changed since this change's proposed update to it was written." Agents act on that field. The report stays in its own field for detail.

## Alternatives tested or rejected

| Alternative | Why not | Evidence |
| --- | --- | --- |
| Writable planning checkout per change, for changes beside the code | The change never writes there | Table at the top, s3 |
| `openspec sync` from a path | Needs a shared filesystem. Second meaning for a name others want. | R1, [#1683](https://github.com/Fission-AI/OpenSpec/issues/1683) |
| `archive --to <root>` | Writes into a checkout the developer does not own | #2334, #2343 sandbox result |
| Git patches | Conflict on independent additions | [x1](../evidence/scenarios/x1-git-patch-alternative.txt) |
| Edited copy of the whole spec | Taking it as given reverts everything merged since. Works only with a base and a careful reader. | R1 |
| Prose description only | Two agents wrote two different requirements from the same prose | R1 |
| Stored acceptance state | Wrong the moment anyone merges by hand or reverts | p2 |
| Base file | Late, extra command, read commands that write | p1 |
| A list of open proposals for owners | A status system. The pull request already notifies. | Not built |

## Related work

How each open direction overlaps with this one. "Influence" is what it changed here.

| Issue | Problem it addresses | Overlap | Influence | Still relevant on its own? |
| --- | --- | --- | --- | --- |
| [#1387](https://github.com/Fission-AI/OpenSpec/issues/1387) | Two changes edit one spec and the second overwrites the first | The base and the "changed since" check | Rebuild the base from Git history instead of storing it. Removed the base file. | Yes. It targets same-repo merges at archive. A local delta with the first line gets the same check here. |
| [#1669](https://github.com/Fission-AI/OpenSpec/issues/1669), [#1698](https://github.com/Fission-AI/OpenSpec/pull/1698) | Two open changes claim one requirement and nobody sees it until one archives | Detecting overlapping updates | Complementary. Theirs compares open changes inside one root. Mine compares one change with the owning spec over time. #1698 also showed that a second copy of the apply rules drifts, so the report has none. | Yes. It would catch two adopted proposals in the owner's root before either merges. |
| `openspec-parallel-merge-plan.md` | Fingerprints, then rebase, for parallel changes | Base and reconciliation | Same goal with a revision and an agent edit, no fingerprint store and no rebase command. | Yes, for the deterministic path. |
| [#1460](https://github.com/Fission-AI/OpenSpec/issues/1460) | Archive as prepare, agent work, validate, confirm, finalize | Who prepares and who checks | Same split: OpenSpec owns the checks, the agent owns the judgment. | Yes. |
| [#2289](https://github.com/Fission-AI/OpenSpec/issues/2289) | Sync skill and CLI treat the same delta differently | Owner-side application | Do not add a third behavior. The owner uses whatever their root already uses. | Yes. |
| [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033) | The merge engine is brittle. Agents should reconcile. | Who prepares and who checks | Agent prepares, CLI checks against a base. No new caller for the engine. "Base revision plus overlay" is the shape used. | Yes. It decides what the content of a proposal becomes. |
| [#2247](https://github.com/Fission-AI/OpenSpec/issues/2247) | No way to preview what archive will do | Owner's review before applying | `openspec status` on an adopted change is a partial preview. `archive --dry-run` would complete it. | Yes. |
| [#1683](https://github.com/Fission-AI/OpenSpec/issues/1683), [#1813](https://github.com/Fission-AI/OpenSpec/issues/1813) | A CLI `sync` for a change's own specs | The name `openspec sync` | Removed my `sync` so there is no clash. | Yes. |
| [#1968](https://github.com/Fission-AI/OpenSpec/issues/1968) | Finishing a change and accepting knowledge are one step | Archive coupling | "Keep completing a change distinct from accepting individual knowledge updates." Removed the archive refusals. | Yes. Broader than specs. |
| [#1831](https://github.com/Fission-AI/OpenSpec/issues/1831) | Archive inside the pull request that implements the change | When archive can run | With the refusals gone, a change that proposes updates elsewhere can be archived in its own pull request. | Yes. |
| [#2202](https://github.com/Fission-AI/OpenSpec/issues/2202) | Abandoned and completed changes look the same | A proposal the owners declined | None built. Noted as a limit: a declined proposal has no record on the developer's side. | Yes. |
| [#1647](https://github.com/Fission-AI/OpenSpec/issues/1647) | Users confuse sync, archive and apply | New vocabulary | Added no command and no state name. | Yes. |
| [#1909](https://github.com/Fission-AI/OpenSpec/issues/1909) | Per-requirement provenance | "Why did this requirement change?" | Not needed for this flow. The adopted change and its `Source:` line answer at change level. | Yes. Finer grain. |
| [#2167](https://github.com/Fission-AI/OpenSpec/issues/2167), [#1979](https://github.com/Fission-AI/OpenSpec/issues/1979) | Requirements have no stable identity | The report matches by header | None yet. IDs would make `changed` survive a rename. | Yes. |
| [#2323](https://github.com/Fission-AI/OpenSpec/issues/2323) | Where evidence lives | The base | Prefer existing revisions and pull requests over a new store. That is what the first line does. | Yes. |
| [#2334](https://github.com/Fission-AI/OpenSpec/issues/2334) | Links between changes and external sources | First line, `Source:` line, references | No competing scheme. Both lines should become links. Followed "Avoid an `archive --to` shortcut". | Yes. This work is its slice 5. |
| [#2242](https://github.com/Fission-AI/OpenSpec/issues/2242), [#666](https://github.com/Fission-AI/OpenSpec/issues/666) | Delta grammar is hardcoded | Content format of a proposal | Kept the format out of the model: target, base, content. | Yes. |
| [#2341](https://github.com/Fission-AI/OpenSpec/issues/2341) | Too many steps in skills | Where guidance goes | "Delete unnecessary steps before considering where to move them." Computable checks went to the CLI, three short paragraphs to skills. | Yes. |
| [#2310](https://github.com/Fission-AI/OpenSpec/issues/2310), [#2315](https://github.com/Fission-AI/OpenSpec/issues/2315), [#2321](https://github.com/Fission-AI/OpenSpec/issues/2321) | How to evaluate skills | Method for the agent runs | Fresh sessions, skills isolated from user-level installs, graded on outcome. The harness is on unmerged branches, so the runs here use plain scripts. | Yes. |
| [#2340](https://github.com/Fission-AI/OpenSpec/issues/2340) | Edit specs directly on a branch | Representation | Same target and base, different content. "We shouldn't build another version control system" is why the base is a Git revision. | Yes. |
| [#2335](https://github.com/Fission-AI/OpenSpec/issues/2335) | Multi-repo execution | Acceptance across repos | "Atomic acceptance, not atomic execution." Each owner accepts in their own repo. | Yes. |
| [#1729](https://github.com/Fission-AI/OpenSpec/issues/1729), [#1992](https://github.com/Fission-AI/OpenSpec/pull/1992) | References for monorepos | `path` references | Reused the `{id, path}` shape. Built the smallest resolver. | Yes. Its resolver should replace mine. |
| [#2336](https://github.com/Fission-AI/OpenSpec/issues/2336), [#2342](https://github.com/Fission-AI/OpenSpec/pull/2342), [#2343](https://github.com/Fission-AI/OpenSpec/pull/2343) | Two worktrees share one store checkout | Where a change's planning files live | See [feedback-response.md](feedback-response.md#10-relationship-with-2336). | Yes, for central planning. |

## Verified, inferred, open

**Verified by a script or agent run here**

- A change plans, implements, validates and archives beside the code with no write to the spec repo, including with a read-only checkout.
- Read commands write nothing.
- Updates to different requirements both land. Updates to the same requirement read `changed` on both sides.
- The same proposal reads `in the spec` on an unmerged branch and `not in the spec` on `main`.
- An owner with only a clone and a branch name can adopt, check and merge a proposal.
- Path references work in a monorepo with no store.
- Repo-local output is identical to `main`.
- A released CLI never writes to the spec repo when it meets an `@<name>` delta.

**Inferred**

- Pull requests on a hosted provider behave like branches on a bare remote.
- CI without a checkout of the spec repo behaves like the "another machine" case (`validate` exits 0 with a warning).

**Open**

- Whether the first line should be a [#2334](https://github.com/Fission-AI/OpenSpec/issues/2334) link.
- Whether `@<name>` should sit inside `specs/` or beside it, given older CLIs.
- Whether the owner's `archive` should refuse when a requirement changed since the base.
- How a developer learns that a proposal was declined.
