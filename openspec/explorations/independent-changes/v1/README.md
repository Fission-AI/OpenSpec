# Independent changes and specs

> **Superseded.** This is the first version of the proposal (commit `3a93d032`), kept for reference. `openspec sync`, `openspec rebase`, `.openspec-base.yaml` and the `pending` / `accepted` / `stale` states described here were removed. The current proposal is [../README.md](../README.md), and [../feedback-response.md](../feedback-response.md) says what changed and why.

Exploration for [#2344](https://github.com/Fission-AI/OpenSpec/issues/2344). This page is the proposal. The evidence is in [findings.md](findings.md), [experiments.md](experiments.md) and [evidence/](../evidence/v1/).

## Recommendation

**A change stays beside the code. It can propose updates to a spec another repo owns. The owner pulls the update in.**

Three small pieces make that work:

1. **An address.** A delta at `specs/@<store-id>/<capability>/spec.md` targets the spec that store owns. A plain `specs/<capability>/spec.md` still targets the change's own `openspec/` folder.
2. **A planning base.** OpenSpec records what each requirement said when the change was planned, in `.openspec-base.yaml` inside the change folder.
3. **A pull.** The spec owner runs `openspec sync <path-to-change>` from their own checkout. It writes only where they stand, and refuses if a requirement moved after the change was planned.

Nothing else is new. There is no planning checkout, no second worktree, no approval state, and no new registry. "Accepted" is not stored anywhere. OpenSpec reads it off the owning spec every time.

This is a different direction from [#2336](https://github.com/Fission-AI/OpenSpec/issues/2336), [#2342](https://github.com/Fission-AI/OpenSpec/pull/2342) and [#2343](https://github.com/Fission-AI/OpenSpec/pull/2343). Those give each change its own checkout of the specs repo. This gives each change nothing extra, because the experiments showed the checkout was never the thing a change needed. It needed an address for its delta and a memory of what it planned against.

## Before and after

One team spec repo (`team-specs`) owns `auth`. A developer in a `web-app` worktree asks their agent to propose enterprise SSO.

**Today, measured on `main`** ([evidence](../evidence/scenarios/b1-baseline-today.txt)):

| The developer does | What happens |
| --- | --- |
| Plans beside the code with an `auth` delta | `archive` creates a second, local `openspec/specs/auth/spec.md`. The shared spec never hears about it. |
| Does the same with a MODIFIED delta | `archive` aborts: "target spec does not exist". |
| Follows the documented path and plans in the store with `--store` | The plan is written into the one registered checkout of `team-specs`. The code worktree carries no plan. |
| Two changes modify the same requirement there | The second `archive` silently reverts the first. 7 days became 30 again, and `validate` said both were valid. |

**With this branch:**

```text
web-app worktree (code + plan, one PR)          team-specs (owned elsewhere)
openspec/changes/add-enterprise-sso/            openspec/specs/auth/spec.md
  proposal.md  design.md  tasks.md                        ▲
  specs/@team-specs/auth/spec.md   ── proposes ──────────┘
  .openspec-base.yaml                        owner runs: openspec sync <change>
```

1. The developer says: `/openspec Propose a change to support enterprise SSO`.
2. The agent writes the whole change in the code worktree. The `auth` delta goes to `specs/@team-specs/auth/spec.md`. The store checkout is not touched.
3. The change rides the code pull request. Reviewers see the code and the proposed spec update together.
4. `openspec status` shows where the update stands:

   ```text
   Spec updates:
     auth (in team-specs): pending, planned against 071b982
       + SSO login: pending
   Next: Propose the pending updates to team-specs: in a team-specs checkout
         on its own branch, run: openspec sync <path-to-change>
   ```

5. A spec owner runs that one command in their own clone, reviews `git diff`, and opens a pull request the usual way.
6. Once the update is in the developer's copy of `team-specs`, `status` says `accepted` and `archive` goes through.

## What happens when two changes collide

This is the part the exploration spent the most time on.

| Situation | What OpenSpec does |
| --- | --- |
| Two changes add or modify **different** requirements of one spec | Both apply. The earlier one survives. No one reconciles anything. |
| Two changes modify the **same** requirement | The second one reads `stale`. `sync` refuses and writes nothing. `validate` warns. |
| The author reconciles | They update the delta to keep what was accepted, then run `openspec rebase <change>`. The update is `pending` again. |
| A change is accepted, then a later change rewrites that requirement | The first one still reads `accepted`. The owning repo's Git history has its text. |
| The developer has a read-only checkout, or none | Planning and implementing work. `validate` warns that the shared spec was not checked and still exits 0. |
| The change is abandoned | Delete the folder. Nothing was written anywhere else. |
| Part of a change was accepted | `status` lists each requirement with its own state. `archive` waits, or `archive --skip-specs` drops the rest. |

The stale case, from [the overlap run](../evidence/v1/s2-overlap.txt):

```text
Spec updates:
  auth (in team-specs): stale, planned against a57f775, team-specs is now at 2f5f074
    ~ Session expiry: stale, changed in team-specs after this change was planned
Next: Reconcile @team-specs/auth: read the current spec, update the delta so it
      keeps what was accepted since, then run: openspec rebase remember-me
```

## What real agents did with it

Nine headless sessions (Claude and Codex) ran against real Git repos and worktrees. Transcripts are in [evidence/agents/](../evidence/v1/agents/).

| Step | Result |
| --- | --- |
| Two agents plan SSO and a 7-day expiry against the same `auth` spec, in separate code worktrees | Both wrote `specs/@team-specs/auth/spec.md`. The store was untouched. |
| A third agent (Codex, sandboxed to its worktree) plans "remember me", overlapping the expiry change | Same. It noticed the overlap by itself and noted it in the proposal. |
| SSO is accepted. A fresh agent resumes the expiry change | It named the spec and revision it was planned against, saw the spec had moved, and found that the new SSO text hard-codes 30 days. It stopped and asked before widening the delta. |
| Expiry is accepted. A fresh Codex session resumes "remember me" | It read `stale`, ran the suggested `git diff`, rewrote its delta to keep 7 days and the SSO rule, ran `openspec rebase`, then implemented. |
| Final shared spec | Seven requirements. SSO, the 7-day limit and the 90-day remembered limit are all present. |

Two things did not work the first time, and both changed the design. They are in [experiments.md](experiments.md) (E5 and E7).

## Try it

```bash
pnpm install && pnpm build
```

```bash
OPENSPEC_BIN="$PWD/bin/openspec.js" sh openspec/explorations/independent-changes/lab/s2-overlap.sh
```

Each script in [lab/](../lab/v1/) builds real repos in a temp folder with an isolated registry and prints every command it runs. [lab/README.md](../lab/v1/README.md) lists them.

Tests: `pnpm vitest run test/commands/spec-updates.test.ts` (10 end-to-end cases).

User docs: [`docs-lab/multi-repo/stores.md`](../../../../docs-lab/multi-repo/stores.md) and the `openspec sync` and `openspec rebase` entries in [`docs-lab/reference/cli.md`](../../../../docs-lab/reference/cli.md).

## What existing users see

- **Repo-local projects** work as before. The one visible difference is a `.openspec-base.yaml` file in changes that modify, remove or rename a requirement. `archive` now refuses when one of those requirements changed underneath the change, which used to overwrite silently.
- **Central planning in a store** works as before and gets the same guard.
- **Nobody has to adopt `@` deltas.** They only matter when a project lists a store under `references:`.

## How finished this is

| Part | State |
| --- | --- |
| `@<store-id>` delta addressing, validation, archive routing | Built and tested. |
| Requirement states, `status` output, `sync`, `rebase` | Built and tested. Command names and output wording are a first draft. |
| Planning-base file written by `status` and `validate` | Works. Writing a file from a read command is a judgment call worth a second opinion. |
| `sync` reuses the merge code in `specs-apply.ts` | Works for whole-requirement updates. That code is in maintenance mode ([#2033](https://github.com/Fission-AI/OpenSpec/issues/2033)), so the header-matching limits apply. |
| Skill text for the spec owner's side | Written, not verified. The lab agents loaded the released skills, so this text was never read by an agent. |
| Monorepo path references | Not built. Needs [#1992](https://github.com/Fission-AI/OpenSpec/pull/1992). |

## Limits

- **It compares requirement text, not meaning.** A change that conflicts with a requirement it does not touch still reads `pending`. `status` prints a `git diff` command for the rest of the spec when the owner moved. One agent caught such a conflict this way (E8). Nothing guarantees it.
- **"Accepted earlier" needs Git history.** A shallow clone that lacks the commit reads an accepted, later rewritten update as `stale`.
- **Older CLIs do not fail closed.** A released CLI that archives a change with an ADDED-only `@team-specs/auth` delta creates a local `openspec/specs/@team-specs/auth/spec.md`.
- **The owner needs the change on disk.** `sync` takes a path, so the owner checks out the code repo's branch. Fetching from a pull request URL is not built.
- **A change planned before this version has no base** until its first `status` or `validate`. The base it records is the spec as it is then.

## Where this leaves the related work

- **[#2336](https://github.com/Fission-AI/OpenSpec/issues/2336), [#2342](https://github.com/Fission-AI/OpenSpec/pull/2342), [#2343](https://github.com/Fission-AI/OpenSpec/pull/2343):** I recommend not continuing them. #2343 found that Claude Code and the Codex sandbox both block writes to a store outside the workspace, and answered by moving a store copy into the worktree. This direction removes the need to write to the store at all.
- **[#2334](https://github.com/Fission-AI/OpenSpec/issues/2334):** slice 5 asks for "a change that proposes a delta against an externally owned spec, validates against the correct baseline, and produces a reviewable update in the owning root". This branch is a working version of that slice.
- **[#2340](https://github.com/Fission-AI/OpenSpec/issues/2340):** editing specs directly on a branch fits specs that live with the code. It does not cover a spec someone else owns, so the two can coexist.
- **[#2033](https://github.com/Fission-AI/OpenSpec/issues/2033) and `openspec-parallel-merge-plan.md`:** the planning base is Phase 0 and `rebase` is Phase 1 of that plan, built smaller.
- **[#1992](https://github.com/Fission-AI/OpenSpec/pull/1992):** once path references land, `@<ref>` deltas extend to monorepos with no new concept.
