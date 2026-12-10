# Strategy 8: changes stay in the workspace, specs can live elsewhere

Status: exploration, not for merge. Built from `main` at `4c2da48f`. Nothing is committed.

## The result in one table

Sessions are real Claude Code (Opus 5.5) and Codex (gpt-6.2-sol) runs with the prompts a user would type. A session counts only if the files and Git state are right. A blocked session is a failure.

| Stage | `main` | Strategy 8, final build (round 3) |
| --- | --- | --- |
| Two concurrent sessions each propose a change | 0 of 4 | 6 of 6 |
| Fresh sessions resume and implement | not reached | 6 of 6 |
| Fresh sessions archive | not reached | 6 of 6 |
| One fresh session in the spec repository publishes both updates | not reached | 3 of 3 |
| "Plan it in the team specs repo" from a code worktree | not run | 2 of 3 (Codex blocked by its sandbox) |
| Ordinary single repository, start to finish | 2 of 2 | 2 of 2 |

Round 3 is three labs: a Claude pair, a Codex pair, and one of each. Codex ran in detached-HEAD worktrees with its default `workspace-write` sandbox. Claude ran with `-w` worktrees and `acceptEdits`.

On `main` both Claude sessions wrote their changes into the one shared spec checkout, and both Codex sessions were blocked by the sandbox and wrote nothing.

## What the developer does

1. Connect once: register the spec repository on the machine (`openspec store register <path> --id team-specs`) and add one line to the project's `openspec/config.yaml`:

   ```yaml
   store: team-specs
   ```

2. Open any number of coding-agent worktrees and say "Propose a change to add refunds". Each change is written into that worktree's own `openspec/changes/`. The agent reads the shared specs where they are and never writes there.
3. In a fresh session say "Continue the refunds change", then "Archive the refunds change". The change is archived in the worktree. The agent reports that the spec update is not published yet and prints one command.
4. In any checkout of the spec repository say "Publish the spec updates that are waiting", or run the printed command. The updates are applied there and each change is recorded in that archive. Review and merge it like any other diff.

## The design

One rule changed and three small things were added.

**The rule.** The nearest `openspec/` folder is always the project. A `store:` line no longer moves the whole project into the store. It only says where the main specs are read from.

| | `main` | Strategy 8 |
| --- | --- | --- |
| Changes, archive, config | In the store | In the project (the worktree the session runs in) |
| Main specs | In the store | In the store |
| `--store <id>` | Whole store | Whole store (unchanged) |
| Project has its own `spec.md` files | Line ignored with a warning | Line ignored with a warning (unchanged) |

**Added: finishing without writing to the store.** `openspec archive` in such a project archives the change locally and writes no specs. Its result carries `specsPending` with the specs involved and the command that publishes them.

**Added: publishing by pulling.** `openspec archive <name> --from <project>` runs in a checkout of the store. It copies the change in, applies the deltas with the existing archive engine, and records the change in the store's archive. The project is only read. Running it twice changes nothing the second time.

**Added: seeing what is waiting.** `openspec list` in a store shows `incoming`: changes in connected projects (and all their Git worktrees) whose spec updates are not in the store's archive yet. In a project it shows `storeChanges`: changes being planned in the store itself. Both are computed from files on every run. Nothing is recorded, so nothing can drift.

**Added: a lost-work guard.** `openspec new change` records the store revision the change was planned against (`specs_revision`). Publishing refuses, and writes nothing, when a requirement the change modifies, removes or renames has changed in the store since that revision.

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
3. **"Connects once" is once per machine.** The config line is committed once for everyone, but each machine must register its clone of the spec repository. That is the same as `main` today.
4. **Central planning inside a sandbox is not possible from a code worktree.** Planning in the store writes to another repository. That is what a sandbox forbids. The honest answer is to open the spec repository itself for that work. It works from a code worktree when the tool permits the write.

## Evidence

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

### Deterministic test

`test/cli-e2e/specs-in-store-journey.test.ts` runs the same journey with no agent, on real Git with detached worktrees: concurrent planning, local archive, `incoming`, publish, idempotent re-publish, the refusal when a requirement changed since planning, and central planning with `--store`. 3 of 3 pass.

### Unit suite

6,642 pass and 24 fail, in 10 files. All 24 assert the behaviour this strategy replaces: a config-only project resolving entirely to its store (`root.source === 'declared'`, changes listed from the store, schemas, lifecycle and context read from the store). I did not rewrite them. They are the list of what changes for existing users.

## Remaining failures and open decisions

1. **Existing config-only projects change behaviour.** On `main` a project with only a `store:` line has its changes in the store. Here its changes are local, and the ones already in the store appear under `storeChanges` and need `--store <id>`. The workspace and store features are pre-release, so I did not build a migration. This is the decision to make before anything merges.
2. **Schemas, lifecycle and context now come from the project, not the store.** A team that keeps custom schemas in the spec repository would have to copy them or we add a fallback. Not built.
3. **A project cannot mix its own specs with store specs.** If the project has any `spec.md` of its own, the `store:` line is ignored, as on `main`. Mixed ownership is what #2346 covers with a separate folder per owner. The two could be combined.
4. **`incoming` only sees projects this machine knows.** It reads the list written by `openspec init` and `openspec update`, plus each project's Git worktrees. A project on a teammate's machine or an unmerged remote branch is invisible. `--from <path>` always works for a path you have.
5. **Central planning from a sandboxed code worktree is blocked.** The Codex session said so plainly and wrote nothing. Opening the spec repository itself is the path.
6. **Each machine still registers the store once.** An unregistered store is a hard error with a fix line, as on `main`.
7. **Conflicts are detected per requirement, not resolved.** The guard refuses to overwrite a requirement that changed since planning. Two updates that add different requirements both apply. Whether two requirements contradict each other is left to review.
8. **The word "publish".** One session read it as "push". The skill text now says commit or push only when asked, and that held in 3 of 3 runs, which is a small sample.
9. **Headless runs cannot answer questions.** Three sessions across all rounds stopped to ask the user something reasonable. That is correct interactive behaviour and still a failure by the rule in the brief.
10. **Not tested:** Windows, tools other than Claude Code and Codex, the Codex cloud environment, bulk archive, and a spec repository the user cannot write to at all.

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
