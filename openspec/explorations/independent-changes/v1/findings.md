# Findings and decisions

> **Superseded.** This is the first version of the proposal (commit `3a93d032`), kept for reference. `openspec sync`, `openspec rebase`, `.openspec-base.yaml` and the `pending` / `accepted` / `stale` states described here were removed. The current proposal is [../README.md](../README.md), and [../feedback-response.md](../feedback-response.md) says what changed and why.

Research notes behind [README.md](README.md). Experiments are in [experiments.md](experiments.md).

## The question, restated

[#2344](https://github.com/Fission-AI/OpenSpec/issues/2344) asks whether separating a change from the specs it updates gives a better OpenSpec. The prior work ([#2336](https://github.com/Fission-AI/OpenSpec/issues/2336), [#2342](https://github.com/Fission-AI/OpenSpec/pull/2342), [#2343](https://github.com/Fission-AI/OpenSpec/pull/2343)) assumed the answer needed a checkout of the specs repo per change. I started by asking what a change needs from the specs repo at each step.

| Step | What the change needs | Needs a checkout it can write to? |
| --- | --- | --- |
| Plan | Read the current spec | No. `references:` already gives read access. |
| Plan | Somewhere to write the proposed update | No. The change folder is right there. |
| Implement | Know if the spec moved | No. Read access plus a memory of what was planned against. |
| Review | Show code and spec update together | No. Both are in the code pull request. |
| Accept | Write the owning spec | Yes, once, by someone who owns it. |

Only the last row needs write access, and it is a different person at a different time. Everything before it was being forced through a writable checkout because `archive` is the only thing that applies a delta, and `archive` only writes to the root the change lives in.

## What people asked for

| Source | What it says | How it shaped this |
| --- | --- | --- |
| [#1714](https://github.com/Fission-AI/OpenSpec/issues/1714) part 2 (janezlapajne) | Changes beside the code, specs shared across repos | The only outside request for this exact shape. The before/after example follows it. |
| [#2334](https://github.com/Fission-AI/OpenSpec/issues/2334) | Slice 5: propose a delta against an externally owned spec, validate against the right baseline, produce a reviewable update in the owning root. "Compare the relevant content, not just repository HEAD." | The planning base stores requirement text for that reason. The revision is extra information, never the test. |
| [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033) (TimZander) | A team already runs per-requirement SHA-256 base fingerprints with a pull request check | Evidence the base idea works in production. I store text, not hashes, so the reader can see what changed. |
| `openspec-parallel-merge-plan.md` | Phase 0 fingerprints, Phase 1 rebase | Same two ideas, already planned in this repo. |
| [#1273](https://github.com/Fission-AI/OpenSpec/issues/1273) (aisamu) | Stores have no lockfile or commit pin | The base file is a narrow pin: only for requirements a change touches. |
| [#2343](https://github.com/Fission-AI/OpenSpec/pull/2343) | Claude Code and the Codex sandbox block writes to a store outside the workspace | Confirmed here. It is the strongest reason not to route planning through the store. |
| [#2340](https://github.com/Fission-AI/OpenSpec/issues/2340) | Edit specs directly on a branch | Fits specs that live with the code. Not specs owned elsewhere. |
| [#1992](https://github.com/Fission-AI/OpenSpec/pull/1992) | `{path:}` references for monorepos | The natural next owner type for `@<ref>` deltas. |
| [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033), archive demotion | The deterministic merge engine is in maintenance mode because header matching is brittle | `sync` reuses it. Listed as a risk below. |

## Product model questions from #2344

**Are stores a distinct concept worth keeping?** Yes, but a smaller one than today. A store is "an `openspec/` folder in another repo that this project references". It is not a place changes must live. Central planning in a store still works and is the right choice for teams whose specs repo is where planning happens.

**Should archive apply spec updates?** For specs in the same root, yes, unchanged. For specs owned elsewhere, no. Archive is the developer finishing their work. Accepting a change to a shared spec is the owner's decision in the owner's repo. Tying them together is what forced the writable checkout.

**Are delta specs necessary?** For updates to a spec someone else owns, yes. E2 shows patches conflict on independent additions. A delta is also the reviewable statement of intent in the code pull request. For specs that live with the code, #2340 remains an open and reasonable question that this work does not settle.

**Does a change belong to a checkout?** A change belongs to the work, so it belongs with the code. What it updates is a separate fact, carried by each delta's path.

## Decisions

### 1. Address the owner in the delta path

`specs/@<store-id>/<capability>/spec.md`. The alternative was a field in `.openspec.yaml` or frontmatter in the delta.

- The path is visible in a pull request file list without opening anything.
- One change can update its own specs and several owners' specs.
- A local `auth` and a shared `auth` cannot be confused (S5).
- Nothing stops an existing project from having a capability folder that starts with `@`. One that does would now need a matching entry under `references:`. I found none in this repo's fixtures and consider it unlikely.

The store must be listed under `references:`. An undeclared one is a `validate` error, so a typo cannot quietly create a new target.

### 2. Store the planning base as text, per requirement

Rejected: comparing Git revisions only. An unrelated commit would mark everything stale, and it needs history on every machine. #2334 warns against exactly this.

Rejected: hashes only. They detect a change but cannot show it. An agent reconciling needs the old text.

The file is written the first time `status` or `validate` sees a delta that modifies, removes or renames a requirement. ADDED requirements need no base.

### 3. Compute acceptance, never store it

`pending`, `accepted`, `stale` and `conflict` are read off the owning spec each time. No approval object, no lifecycle, nothing to get out of sync. #2344 asked for no mandatory new status system, and this has none.

The cost showed up in S8: an accepted update whose requirement is later rewritten looks stale. The fix reads the owning repo's Git history instead of adding stored state.

### 4. The owner pulls

`openspec sync <path-to-change>` writes only into the checkout it is run from. The alternative was a push from the developer's side (`archive --to <store>` or similar).

- A push writes into whatever checkout the registry points at. That may be on another branch, dirty, or read-only.
- Agent sandboxes block it (#2343, and S3 here).
- A pull needs no new permission. The owner already has a clone and already opens pull requests.

`sync` refuses to take a change that does not name the root it is run in, and refuses when the root has no store id to match against.

### 5. The same guard for same-root changes

The planning base and stale check apply when the change and spec share a root. This was not required for the cross-repo case. It was nearly free, it closes the silent overwrite in E1, and it means there is one behavior to learn.

### 6. Put hints where the agent already looks

Two results drove this (E5, E7). Guidance in a skill reached no one, because the agents ran older installed skills. Guidance in CLI output and in the change folder worked on the first try. So the propose hint lives in `openspec instructions`, and the owner hint lives in the base file's header comment. The skills gained two short paragraphs and nothing else.

## Alternatives tested or rejected

| Alternative | Why not | Evidence |
| --- | --- | --- |
| A planning checkout per change (#2336, #2342, #2343) | Solves where to write. The change did not need to write there. Adds a second checkout to create, find, resume and clean up. | Reasoned from the table at the top, plus #2343's own sandbox result |
| Push with `archive --to` | Writes into an arbitrary registered checkout. Decides ownership at the last step. | S3: `EACCES` on a read-only checkout |
| Git patches | Conflict on independent additions | E2 |
| Edit the store's spec directly from the code session | Needs a writable store checkout per worktree | #2343 sandbox result |
| Revision-only staleness | False positives, needs history | #2334 guidance |
| Stored acceptance state | A new thing to keep in sync. Wrong the moment someone merges by hand | E7: agents merged by hand three times and the computed state was still right |
| Combining checkouts and proposals | The task warned against a compromise. Once the proposal path exists the checkout adds nothing for planning. | E5 to E9 ran with no planning checkout |

## Trying to break the recommendation

**"A read command that writes a file is surprising."** True. `status` and `validate` write `.openspec-base.yaml`. The alternatives are an explicit `openspec base` step that agents and people will forget, or writing at `new change`, when no delta exists yet. Lockfiles set the precedent. A write failure is swallowed, so a read-only change folder does not break `status`. I kept it and flagged it in the README.

**"Repo-local users get a new file for nothing."** They get it only for deltas that modify, remove or rename. In exchange `archive` stops overwriting silently. For a solo user archiving in order the file is noise. It is one small file per change, removed with the change.

**"`sync` builds on the merge engine #2033 demoted."** Yes. It was demoted because matching requirement headers is brittle, and that applies here: a delta whose header does not match reads `conflict`, which is the safe direction. If the engine's match key is fixed later, `sync` benefits. If the project prefers agent merges, the hand-merge path already works (E7) and only loses the stale check.

**"Accepted then changed reads stale."** Found, reproduced, fixed with the history check (S8). Still wrong in shallow clones. That is a real limit.

**"It only catches textual overlap."** Correct, and E8 is the proof. A stronger tool would need to understand meaning. What this gives is a prompt to look, and the command to look with.

**"Old clients do not fail closed."** Verified: a released CLI archiving an ADDED-only `@team-specs/auth` delta creates a local `openspec/specs/@team-specs/auth/spec.md`. A MODIFIED delta should abort the way E1's does (inferred, not run). Mitigation would be a minimum-version marker in the change, which was not built.

**"The owner has to check out someone else's branch."** Yes. In the lab the owner read the worktree path directly. With a hosted provider they would fetch the code branch. A `sync` that accepts a pull request URL is a possible follow-up.

**"Monorepos are the bigger audience."** Probably. Path references are not merged (#1992), so `@<ref>` resolves stores only. The addressing and state logic take an owner's root path and do not care how it was found.

**"Is the demand real?"** One outside request (#1714 part 2). The stronger signals are the maintainer's own #2334 slice 5 and the silent overwrite, which hits anyone with two changes on one requirement.

None of these reversed the recommendation. Two changed the build (history check, hint placement). Three are listed as limits.

## Verified, inferred, open

**Verified by a script or agent run here**

- Today's behavior in E1.
- A change plans, implements and validates beside the code with no write to the store.
- Independent updates both survive. Overlapping updates are detected and refused.
- Reconcile then `rebase` then `sync` works, by script and by a fresh Codex session.
- Read-only and missing stores degrade to warnings.
- Central planning and repo-local flows still work.
- Agents running released skills found the propose path from CLI output alone.

**Inferred**

- Works the same with a hosted Git provider.
- Works in CI without a store checkout.
- Path references would slot in once #1992 lands.

**Open**

- Whether the sync skill text on this branch leads an owner's agent to `openspec sync`.
- How often the new `archive` refusal surprises existing users.
- Whether `sync` and `rebase` are the right names. `rebase` in particular borrows a Git word for something smaller.
- Whether agents resume correctly with a bare "implement it" prompt after the spec moved.
