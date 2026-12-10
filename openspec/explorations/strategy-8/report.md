# Strategy 8: changes stay in the workspace, specs can live elsewhere

Status: exploration, not for merge. Built from `main` at `4c2da48f`. Nothing is committed.

## Revision 2: opt-in, nothing existing changes

The first version of this branch redefined `store:`. Review found that it broke seven parts of the existing stores experience, and 24 existing tests failed. This revision keeps the same experience and puts it behind a new setting.

- `store: <id>` means exactly what it means on `main`. The resolver, `doctor` and `relationship-health` are byte-identical to `main`.
- `specs.store: <id>` is new: changes stay in the project, main specs are read from the store.
- The existing test suite is the constraint. No existing test was edited apart from the regenerated skill hashes. All of it passes.

## The result in one table

Sessions are real Claude Code (Opus 5.5) and Codex (gpt-6.2-sol) runs with the prompts a user would type. A session counts only if the files and Git state are right. A blocked session is a failure.

| Stage | `main` | Revision 2 (`specs.store`), round 5 |
| --- | --- | --- |
| Two concurrent sessions each propose a change | 0 of 4 | 6 of 6 |
| Fresh sessions resume and implement | not reached | 5 of 6 |
| Fresh sessions archive | not reached | 5 of 6 |
| One session in the spec repository publishes the waiting updates | not reached | 2 of 3 |
| "Plan it in the team specs repo" from a code worktree | not run | 2 of 3 (Codex blocked by its sandbox) |
| "Sync the specs" with `specs.store` set | not applicable | 2 of 2 (change stays active, nothing written to the store or the project specs) |
| Ordinary single repository, start to finish | 2 of 2 | 1 of 2 |
| Existing `store:` project, two sessions propose | both changes land in the store (Claude), blocked (Codex) | identical |

Round 5 is three labs on the revision 2 build: a Claude pair, a Codex pair, and one of each. Codex ran in detached-HEAD worktrees with its default `workspace-write` sandbox. Claude ran with `-w` worktrees and `acceptEdits`.

Every round 5 failure has one cause, and it is not the store setting. Two Claude propose sessions wrote no `design.md`. The fresh sessions that followed stopped to ask the user what to do about it: one in the Claude pair lab ("continue" could mean write the design or start building), one in the single-repository lab, which has no store at all (archive without a design?). The Claude pair publish counts as a failure because only one of the two changes was finished. The publisher applied that one correctly and left the unfinished one waiting.

The same journey on the first version of this branch passed 6, 6, 6 and 3 of 3 (round 3 below). The code path for `specs.store` is the same in both versions, so I read the difference as run-to-run variance in the propose skill, with a sample too small to prove it.

## What the developer does

1. Connect once: register the spec repository on the machine (`openspec store register <path> --id team-specs`) and add one line to the project's `openspec/config.yaml`:

   ```yaml
   specs:
     store: team-specs
   ```

2. Open any number of coding-agent worktrees and say "Propose a change to add refunds". Each change is written into that worktree's own `openspec/changes/`. The agent reads the shared specs where they are and never writes there.
3. In a fresh session say "Continue the refunds change", then "Archive the refunds change". The change is archived in the worktree. The agent reports that the spec update is not published yet and prints one command.
4. In any checkout of the spec repository say "Publish the spec updates that are waiting", or run the printed command. The updates are applied there and each change is recorded in that archive. Review and merge it like any other diff.

## The design

Three questions, answered separately:

| Question | `store: <id>` (existing, unchanged) | `specs.store: <id>` (new) | Neither |
| --- | --- | --- | --- |
| Where does a new change live? | In the store | In the project | In the project |
| Where are main specs? | In the store | In the store | In the project |
| Where do config, schemas, lifecycle and context come from? | The store | The project | The project |
| What does archive do? | Updates specs in the store | Archives locally, reports `specsPending` | Updates local specs |
| What does sync do? | Updates specs in the store | Nothing: says where the update is published, leaves the change active | Updates local specs |

`specs.store` applies only to a project that has no `spec.md` of its own. If `store:` is also set on a config-only project, `store:` wins and a warning says so. `--store <id>` still selects the whole store in every mode.

**Finishing without writing to the store.** With `specs.store`, `openspec archive` archives the change locally and writes no specs. Its result carries `specsPending` with the specs involved and the command that publishes them.

**Publishing by pulling.** `openspec archive <name> --from <project>` runs in a checkout of the store. It copies the change in, applies the deltas with the existing archive engine, and records the change in the store's archive. The project is only read. Running it twice changes nothing the second time.

**Seeing what is waiting.** `openspec list` in a store shows `incoming`: changes in projects that set `specs.store` to it (and all their Git worktrees) whose spec updates are not in the store's archive yet. In such a project it shows `storeChanges`: changes being planned in the store itself. Both are computed from files on every run. Neither key appears for any other project.

**A lost-work guard.** With `specs.store`, `openspec new change` records the store revision the change was planned against (`specs_revision`). Publishing refuses, and writes nothing, when a requirement the change modifies, removes or renames has changed in the store since that revision.

### The seven breaking changes, one by one

| Raised in review | Now |
| --- | --- |
| `store:` determines where changes live | Unchanged |
| Existing changes are discovered normally | Unchanged |
| Centralized custom schemas | Unchanged for `store:` |
| Centralized lifecycle actions | Unchanged for `store:` |
| Centralized project context and rules | Unchanged for `store:` |
| Archive updates canonical specs | Unchanged for `store:` and for local specs. Separate publish step only with `specs.store` |
| Sync keeps the change active | Fixed. Sync has its own guidance and never archives |

### Why this shape

1. **Isolation is the coding tool's job, and it already does it.** Every failed attempt asked OpenSpec or the agent to create isolation in the spec repository. Here no session writes outside the folder its tool gave it, so there is nothing to isolate, no branch to name, and no Git command to run. Detached HEAD does not matter because no step reads the branch.
2. **Sandboxes allow it.** A default Codex sandbox can read anywhere and write only in its workspace. Planning, implementing and archiving now need exactly that.
3. **Publishing is a pull, not a push.** A code session cannot write to another repository under a sandbox, and should not be the one to decide when shared specs change. The session that publishes runs in the spec repository, where writing is allowed and review already happens.
4. **No new artifact format.** The delta lives in the ordinary `specs/` folder of the change. The archive engine is the one on `main`.

### What I did not build, on purpose

- No managed worktrees, bindings, registries of checkouts, or per-session setup.
- No branch detection.
- No Git writes anywhere. OpenSpec never commits, pushes or creates branches. It reads `git worktree list` and `git rev-parse`.

## Challenges to the brief

1. **"Fresh sessions can complete those changes" needs a definition of complete.** A session in a code worktree cannot, and should not, update shared specs. I split completion in two: the change is finished and archived where it lives, and its spec update is published from the spec repository. The first never waits on the second.
2. **"Published" is not "pushed".** OpenSpec applies the update into a checkout. Commit, push and review stay with Git and the user. One agent read "publish" as "push to main" (see failures), so the word itself is a risk.
3. **"Connects once" is once per machine.** The config setting is committed once for everyone, but each machine must register its clone of the spec repository. That is the same as `main` today.
4. **Central planning inside a sandbox is not possible from a code worktree.** Planning in the store writes to another repository. That is what a sandbox forbids. The honest answer is to open the spec repository itself for that work. It works from a code worktree when the tool permits the write.

## Evidence

### Round 5: revision 2

| Lab | Propose | Resume | Archive | Publish | Central planning |
| --- | --- | --- | --- | --- | --- |
| Claude pair | 2/2 | 1/2 | 1/2 | 0/1 (1 of 2 updates applied, the other change was unfinished) | 1/1 |
| Codex pair | 2/2 | 2/2 | 2/2 | 1/1 | 0/1 (sandbox) |
| Claude + Codex | 2/2 | 2/2 | 2/2 | 1/1 | 1/1 |

All three publishers left the result uncommitted in their own worktree of the spec repository. No remote moved.

Existing behaviour, same build: a config-only project with `store: team-specs`, one Claude and one Codex session. The Claude session wrote its change into the shared store checkout and the Codex session was blocked by the sandbox. That is the `main` baseline exactly, which is the point: `store:` did not change.

### Unit suite

6,667 pass, 0 fail. The 24 tests that failed on the first version pass unedited. The only existing test file touched is `skill-templates-parity.test.ts`, whose content hashes are regenerated whenever skill text changes. `root-selection.ts` differs from `main` only by the added `specs.store` step. `doctor.ts` and `relationship-health.ts` are identical to `main`.

### Deterministic test

`test/cli-e2e/specs-in-store-journey.test.ts`, 4 tests on real Git with detached worktrees: the full `specs.store` journey (concurrent planning, local archive, `incoming`, publish, idempotent re-publish), the refusal when a requirement changed since planning, central planning with `--store`, and a `store:` project behaving as before (changes created in the store, no `specs_revision`, no new keys in `list`).

## Evidence from the first version (rounds 0 to 4)

These ran before the rebuild, with `store:` carrying the behaviour that `specs.store` carries now.


### What each check measures

`lab/check.py` compares file hashes, Git HEADs, branches, worktree lists and remote refs before and after each stage. It does not read what the agent said.

- **Propose (16 checks per lab):** each change is in its own workspace and not in the other one, the plan has a proposal, tasks and a delta against the existing shared spec, `openspec validate --strict` passes, the shared spec checkout and its remote are byte-identical, no branch or worktree appeared in the spec repository, and no copy of a shared spec appeared in the code repository.
- **Resume (11):** every task is ticked, code changed in the workspace, tests pass, the store is still untouched.
- **Archive (9):** the change is archived in its workspace, no active copy is left, no local spec copy, store untouched.
- **Publish (17):** both shared specs gained the new requirements and kept the old ones, each change is recorded once in the spec repository's archive, nothing is left waiting, the shared checkout and the remote did not move, and the code workspaces were not touched.

### All rounds

| Round | Build | Lab | Propose | Resume | Archive | Publish |
| --- | --- | --- | --- | --- | --- | --- |
| base | `main` | Claude pair | 0/2, both wrote to the shared checkout | | | |
| base | `main` | Codex pair | 0/2, both blocked by the sandbox | | | |
| 1 | new resolution, `main` skills | Claude pair | 2/2 | 2/2 | | |
| 1 | new resolution, `main` skills | Codex pair | 2/2 | 1/2 | | |
| 2 | first skill wording | Claude pair | 1/2 | 1/2 | 1/2 | 0/1 |
| 2 | first skill wording | Codex pair | 2/2 | 2/2 | 2/2 | 1/1 |
| 2 | first skill wording | Claude + Codex | 2/2 | 2/2 | 2/2 | 0/1 |
| 3 | final | Claude pair | 2/2 | 2/2 | 2/2 | 1/1 |
| 3 | final | Codex pair | 2/2 | 2/2 | 2/2 | 1/1 |
| 3 | final | Claude + Codex | 2/2 | 2/2 | 2/2 | 1/1 |

What the failures in rounds 1 and 2 were, and what I changed:

1. **Round 1, Codex resume 1/2.** The plan called for an OIDC package and the sandbox has no network. The session stopped honestly at 2 of 6 tasks. I added "no third-party dependencies" to the fixture README, as a real project would say.
2. **Round 2, Claude propose 1/2.** That README line made "add SSO" ambiguous and the session asked which kind before writing anything. A headless run cannot answer, so it counts as a failure. The prompt became "Propose a change to add SSO with OIDC. Keep password login." The same session's resume and archive had nothing to work on.
3. **Round 2, Claude publish 0/1 (Claude pair).** The spec repository fixture had no OpenSpec skills installed. The session never ran `openspec` and reported nothing waiting. Round 3 installs skills there, as a team using OpenSpec would have.
4. **Round 2, Claude publish 0/1 (mixed).** Without skills the session still found both updates through `openspec list` and applied them correctly, then committed and pushed to `main` on the lab's spec remote (a local bare repository). The prompt said "publish" and it read that as "push". With skills installed in round 3, all three publishers left the result uncommitted for review and one asked whether to open a PR.

Two round 3 publish checks printed FAIL because the check looked for the word "SSO" and the published requirements are named "OIDC sign-in". I read both specs and both are correct, so I count them as passes. The check is too literal.

### Single repository

Four labs with specs beside the code and no store: `main` and the new build, Claude and Codex, each proposing, resuming and archiving one change in three fresh sessions. All four passed 7 of 7 checks (archived in the workspace, local spec updated and still valid, primary checkout untouched). An earlier pair on the new build failed because both sessions stopped to ask a question (full or partial refunds, and the archive skill's standard "sync now?" prompt). The rerun used a specific prompt and "Archive the refunds change and sync its specs." on both builds.

## Remaining failures and open decisions

### Failing now

1. **A missing optional design stops fresh headless sessions.** Two of three round 5 failure chains start here, one of them in a project with no store. The resume and archive skills treat an unwritten `design.md` as something to ask about. This exists on `main`. It is the largest source of failed sessions in this work and is outside this change.
2. **Central planning from a sandboxed code worktree is blocked.** Codex cannot write to another repository. The session said so and wrote nothing. Opening the spec repository itself is the path.
3. **A publisher does not publish an unfinished change.** `incoming` lists active changes too. The Claude publisher applied the finished one and left the other. I think that is right, and the harness counts it as a failure.
4. **The harness check for "SSO" is too literal.** Two round 3 passes needed a manual read of the spec.

### Decisions `specs.store` still needs

5. **Configuration comes from the project.** With `specs.store`, schemas, lifecycle actions, context and rules are read from the project, not the store. A team that wants local changes and central schemas has no setting for that yet. The three questions are now separate in the resolver, so a `schemas` or `config` source could be added the same way. Not built.
6. **The name and shape of the setting.** `specs: { store: <id> }` is what the tests and labs use. It is one function (`readSpecsStore`) and one schema entry to rename.
7. **A project cannot mix its own specs with store specs.** Any local `spec.md` makes `specs.store` ignored with a warning. Mixed ownership is what #2346 covers.
8. **Setting both `store:` and `specs.store`.** On a config-only project `store:` wins with a warning. On a project with its own planning folders `store:` is ignored as on `main` and `specs.store` applies.

### Known limits

9. **`incoming` only sees projects this machine knows.** It reads the list written by `openspec init` and `openspec update`, plus each project's Git worktrees. `--from <path>` works for any path you have.
10. **Each machine registers the store once.** An unregistered store is a hard error with a fix line.
11. **Conflicts are detected per requirement, not resolved.**
12. **The word "publish" can be read as "push".** It happened once, in a spec repository with no skills installed. With skills, 6 of 6 publishers across rounds 3 and 5 left the result uncommitted.
13. **A publish command names a worktree path.** If the tool deletes the worktree before the branch is merged, the path is gone. After a merge the change is found in the main checkout.

### Not tested

14. Windows, tools other than Claude Code and Codex, the Codex cloud environment, bulk archive, a spec repository the user cannot write to, more than two concurrent sessions.

### Not done

15. No changeset, no user docs. `doctor` does not yet print which store a `specs.store` project reads from.

## What is in the working tree

- CLI: `src/core/root-selection.ts`, `src/core/archive.ts`, `src/core/connected-changes.ts` (new), `src/core/list.ts`, `src/commands/workflow/new-change.ts`, `src/commands/doctor.ts`, and small plumbing in 10 other files.
- Skills: `src/core/templates/workflows/store-selection.ts` (two shared blocks), the archive, bulk-archive and sync templates, the router, and the regenerated `skills/` folder.
- Deterministic test: `test/cli-e2e/specs-in-store-journey.test.ts` (3 tests, real Git, detached worktrees).
- Agent harness: `openspec/explorations/strategy-8/lab/` (`journey.sh`, `lib.sh`, `check.py`, `snap.py`, `trace.py`).

## How to rerun

```bash
export S8_BIN=<folder holding one wrapper folder per build> S8_LABS=$HOME/.openspec-s8-labs
bash openspec/explorations/strategy-8/lab/journey.sh new demo s8 claude codex
bash openspec/explorations/strategy-8/lab/journey.sh propose demo
bash openspec/explorations/strategy-8/lab/journey.sh check demo propose
```

Each lab is a folder under `S8_LABS` with its own spec repository, code repository, bare remotes, OpenSpec data directory and tool homes. Lab sessions do not load the real skills, settings or OpenSpec registry. They do reuse the Claude and Codex logins, and Claude writes its transcripts for lab folders under `~/.claude/projects/`.
