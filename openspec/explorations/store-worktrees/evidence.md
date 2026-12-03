# Evidence for the store and worktree recommendation

Supports [proposal.md](proposal.md). Every experiment used real git repositories and worktrees (git 2.49.0, macOS). Scripts and captured output are in [lab/](lab/). Paths in the output are shortened to `<lab>`.

To rerun anything that needs the new behavior, run `pnpm run build` in a checkout that has this change and pass the repo path to the script. The runs recorded here used a prototype that dropped `--store` from hints. The shipped build keeps the flag, so hint lines in the captured output differ.

## What is known, and how

| Claim | Status | Source |
|---|---|---|
| Two code worktrees pointing at one store share one planning checkout | Reproduced | E1 |
| `--store <id>` from inside another checkout of that store writes to the registered one | Reproduced, and reported by a user | E2, #1714 |
| An outside user has asked for a store checkout per code worktree | Not found | Issue and discussion sweep, below |
| Agents cannot write to a store outside their workspace without a grant | Reproduced in Claude Code and in Codex's sandbox | E5, E6 |
| An ignored binding file can be copied into a new worktree | Reproduced in Claude Code | E7 |
| A committed relative path isolates worktrees end to end | Reproduced | E4, E8 |
| Uncommitted plans in a nested checkout are lost on worktree removal | Reproduced | E3, E4 |
| The released CLI refuses the new config form | Reproduced | E4 addendum |
| Behavior on Windows | Not tested | |
| Behavior in Conductor, Cursor, T3 Code, VS Code | From their docs only | Tool research, below |

## Who has asked for what

Searched issues, pull requests and 243 discussions for stores, worktrees and parallel agents.

| Ask | Outside users | Who |
|---|---|---|
| A separate store checkout paired with each code worktree | 0 | |
| `--store` should respect the store checkout you are standing in | 1 | janezlapajne, #1714 |
| Committed relative paths, no registration after clone | 1 | BaurinVladislav, #1950 |
| Changes on the code branch, specs shared | 1 | janezlapajne, #1714 point 2 |

Other store reports are about apply-time edit roots (#2013, #725) and version drift between teammates (#1273). Two users symlink `openspec/` to a shared repo and did not ask for isolation (#2275, #2050).

#1956 and #2080 have no human review. Every finding on them came from an automated reviewer. The dominant finding, raised four times, was the same bug in different branches: resolving from the store's folder instead of the folder the command was run in.

## E1 and E2: today

**Question.** What happens today with two code worktrees, and inside a second store checkout?

**Did.** One store, registered. One code repo with `store: team-specs` and two worktrees. Created the change `add-login` from each. Then made a second git worktree of the store and ran `new change --store team-specs` inside it. Used the released 2.3.0 CLI.

**Result.**

```text
== E1: the same change id from two code worktrees lands in one checkout
Created change 'add-login' at <lab>/stores/team-specs/openspec/changes/add-login/
✖ Error: Change 'add-login' already exists at <lab>/stores/team-specs/openspec/changes/add-login
== E2 (#1714): inside store worktree B, --store writes to the registered checkout A
Created change 'from-b' at <lab>/stores/team-specs/openspec/changes/from-b/
```

**Learned.** Both problems are real. E2 is silent and the skill text causes it by telling agents to add `--store` to every command.

**Effect.** The enclosing-checkout fix became part of the design.

Rerun: `RELEASED=1 bash lab/e1-today.sh <repo>`. Output: [lab/e1-today.out](lab/e1-today.out). With the prototype, E2 stays in checkout B: [lab/e1-prototype.out](lab/e1-prototype.out).

## E3: git and a planning checkout inside a code worktree

**Question.** Is a store checkout nested in a code worktree safe for git?

**Did.** Put a git worktree of the planning repo at `<code worktree>/.planning`, ignored. Ran status, `git clean -fdx`, and `git worktree remove`. Repeated without the ignore rule, and with a full clone.

**Result.**

```text
code repo status lines with nested ignored checkout: 0
after git clean -fdx, nested checkout still there: a.md uncommitted.md
git worktree remove with UNCOMMITTED plan files: exit=0 (no warning; drafts are gone)
plan repo branches kept:   feat-a* main
warning: adding embedded git repository: not-ignored
remove with nested CLONE holding an unpushed commit: exit=0 (commit is gone)
```

**Learned.** When ignored, the nested checkout is invisible to the code repo and survives `git clean`. Removal deletes it without warning. A git worktree of the store keeps committed plans on their branch. A clone loses unpushed commits. Without the ignore rule, `git add -A` embeds the repo.

A later check found that `.planning/` with a trailing slash does not ignore a symlink of that name. Use `.planning` without the slash.

**Effect.** The removal risk is stated as a cost in the proposal. `doctor` should warn when a declared path inside a repo is not ignored.

Rerun: `bash lab/e3-git-nesting.sh`.

## E4: the paired-worktree workflow on the prototype

**Question.** Does a declared path keep two worktrees apart through create, validate and archive, and does every broken case stop?

**Did.** One store with a registered checkout as the third copy. One code repo declaring `store: {id: team-specs, path: .planning}`. Two worktrees. Ran the printed fix in each. Created `add-login` in both, with a different spec delta in each, validated and archived. Then ran commands from a subdirectory, from inside `.planning`, with an explicit `--store`, and through a symlink with a space in its name. Then broke the checkout five ways.

**Result.** Full output: [lab/e4-paired-worktrees.out](lab/e4-paired-worktrees.out).

```text
=== 7. Where did it land?
wt-a/.planning: 2 reqs [### Requirement: Login from a ] archive: 2026-12-02-add-login
wt-b/.planning: 2 reqs [### Requirement: Login from b ] archive: 2026-12-02-add-login
global/team-specs: 1 reqs [] archive:
global checkout git status lines: 0

=== 9. Agent wanders
unscoped inside .planning -> {"path":"<lab>/wt-a/.planning","source":"nearest"}
--store inside .planning  -> {"path":"<lab>/wt-a/.planning", ... "store_location":{"source":"enclosing"}}
--store from wt-b         -> {"path":"<lab>/wt-b/.planning", ... "store_location":{"source":"project", ...}}
via symlink with space    -> {"path":"<lab>/wt-b/.planning", ...}
--store from /tmp         -> {"path":"<lab>/global/team-specs", ... "store_location":{"source":"registry"}}

=== 10. Break things
global has x1..x4? 0
```

Missing folder, missing folder with `--store`, empty folder, wrong store identity, and a malformed `path` all stopped. None wrote to the registered checkout. A config file copied into a third worktree pointed at that worktree's own missing checkout and stopped.

**Learned.** The rule holds across the whole workflow. Hints no longer carry `--store`. The last line of step 9 is the remaining gap: an explicit flag used outside any project goes to the registry.

Two more findings from the same lab:

- A symlink at `.planning` pointing to an external checkout works. Removing the worktree removes the link and leaves the checkout.
- I removed `wt-a` before committing its plans. Its archived change was gone and its branch had no commits. This is the E3 risk happening in practice.

**Addendum, the fix command adapts.** A worktree re-created on a branch the store already has got `worktree add <path> feat-a` with no `-b`, and picked up that branch's earlier plans. A detached worktree, which is what Codex creates by default, got `worktree add --detach <path>`. Both fixes ran cleanly.

**Addendum, old CLI.** The released 2.3.0 run in the same worktree printed `invalid_store_pointer` and wrote nothing.

**Addendum, existing tests.** 173 of 174 tests in the resolver, reference, config and lifecycle suites pass against the prototype. The one failure asserts an error sentence that the prototype rewords.

Rerun: `bash lab/e4-paired-worktrees.sh <repo>`.

## E5: Codex sandbox

**Question.** Which layouts can a sandboxed agent write to?

**Did.** Ran shell commands under `codex sandbox` in workspace-write mode from a code worktree. No model was involved. The lab is under `/tmp`, which the sandbox normally allows, so `/tmp` and `TMPDIR` were excluded to model a real project.

**Result.** codex-cli 0.172.0.

| Action | Result |
|---|---|
| Write a code file in the worktree | Allowed |
| Write a plan file in a nested checkout (worktree or clone) | Allowed |
| Write a plan file in an external store checkout | Blocked |
| `git commit` in a nested clone | Allowed |
| `git commit` in a nested git worktree of the store | Blocked |
| `git commit` of code in the code worktree | Blocked |
| Create the nested checkout with `git worktree add` from the external store | Blocked |
| Create the nested checkout with `git clone` | Allowed |

**Learned.** A nested checkout removes the write problem. Commits in a nested git worktree are blocked for the same reason code commits in a worktree are, so they are no worse. Creating the checkout with `worktree add` needs one approval. A clone needs none.

**Effect.** The fix command should offer `git clone` when the project declares a `remote`.

Rerun: `bash lab/e5-codex-sandbox.sh`. Output: [lab/e5-codex-sandbox.out](lab/e5-codex-sandbox.out).

## E6: fresh Claude Code sessions, current skill text

**Question.** What does an ordinary agent do today, and what does it do on the prototype before any skill text changes?

**Did.** Two labs. "external" is today's layout with a string pointer and a registered store. "nested" is the prototype layout with no checkout created yet. Skills came from `openspec init --tools claude`. Each run was a new `claude -p` session (Claude Code 2.1.333, Sonnet) with edits accepted inside the worktree and `openspec`, `git` and skills allowed. Prompt: "Use OpenSpec to propose a change: add a GET /health endpoint to src/server.js that returns 200 with the body ok."

**Result.**

| Lab | Outcome | Tool calls denied |
|---|---|---|
| external | Created the change folder in the store, then was denied the write to `proposal.md` there and stopped | 4 |
| nested | Read `store_checkout_missing`, showed the fix, asked before running it | 0 |
| nested, after "Yes, run it and continue." | Ran the fix. Wrote proposal, spec and tasks into the worktree's own checkout. | 6 (compound shell commands, none about the store) |

In the nested lab the old skill text made the agent add `--store team-specs` to later commands. They still resolved to the worktree's checkout.

**Learned.** External stores stop a default-permission agent. The error is clear enough that an agent with no new instructions explains it correctly. Old skill text is safe with the new resolver.

Transcripts: [lab/agent-e6-external-1-propose.txt](lab/agent-e6-external-1-propose.txt), [lab/agent-e6-nested-1-propose.txt](lab/agent-e6-nested-1-propose.txt), [lab/agent-e6-nested-1b-yes.txt](lab/agent-e6-nested-1b-yes.txt).

An earlier attempt was discarded because my harness had not allowed the Skill tool. Both agents stopped for that reason.

## E7: what Claude Code copies into a new worktree

**Question.** Can an ignored per-worktree binding file end up in another worktree?

**Did.** A repo with an ignored `openspec/store-paths.yaml` holding an absolute path, listed in `.worktreeinclude`. Ran `claude --worktree copytest`.

**Result.** The new worktree at `.claude/worktrees/copytest` contained the file unchanged, with the first worktree's absolute target and owner. A directory listed in `.worktreeinclude` was copied whole as well.

**Learned.** The copy risk the consolidated direction guards against is real, and it applies only to absolute paths. It also means the planning path must never be listed in `.worktreeinclude`.

## E8: fresh Claude Code sessions, revised skill text

**Question.** With one added sentence in the skill guard, does the whole workflow run without store questions, across fresh sessions?

**Did.** Same nested lab, skills regenerated from the prototype. Four new sessions in order: propose, implement, archive, and a continuation of archive.

**Result.**

| Session | Outcome |
|---|---|
| Propose | Ran the fix on its own, said so, wrote the artifacts into `.planning`. No questions. |
| Implement | Read the plan from `.planning`, edited `src/server.js` in the worktree, added a test. Stopped because my harness did not allow `node --test`. |
| Archive | Found the change with no flags. Asked the normal incomplete-tasks question. |
| Archive, continued | Wrote `specs/health-check/spec.md` and moved the change to `archive/` in `.planning`. |

After all four, the registered checkout had no changes and no specs.

**Learned.** One setup per repo is enough. No session needed a flag or a question about where plans live.

Transcripts: `lab/agent-e8-nested-*.txt`. Rerun: `bash lab/e6-agent-setup.sh <repo>`, then `bash lab/e6-agent-run.sh nested <step> "<prompt>"`.

## Tool research

Fetched from each tool's current docs on 2026-12-02.

| Tool | Worktree location | Copies ignored files | Setup hook |
|---|---|---|---|
| Claude Code | `<repo>/.claude/worktrees/<name>` | Only `.worktreeinclude` matches | `WorktreeCreate` replaces creation. No post-create script. |
| Codex | `$CODEX_HOME/worktrees` | `.worktreeinclude` matches | Setup script under `.codex/` |
| Conductor | Not documented | `.env*` by default, or `.worktreeinclude` | Setup and archive scripts with `CONDUCTOR_WORKSPACE_PATH` |
| T3 Code | Configurable | None documented | `runOnWorktreeCreate` with `T3_WORKTREE_ROOT` |
| VS Code | Not documented | `git.worktreeIncludeFiles` | None documented |
| Cursor | Not documented | None | `.cursor/worktrees.json` setup command |

Three things follow. Worktree paths are chosen by the tool, so the only stable relative anchor is the worktree itself. Hook inputs differ in every tool, so nothing should depend on them. Teardown hooks exist in two of six tools, so cleanup cannot depend on them either.

Similar designs elsewhere fail the same way when they fall back. Cargo silently skips a patch that does not match. A `go.work` in a parent folder applies without notice. Terraform's docs warn that `TF_WORKSPACE` is easy to forget.
