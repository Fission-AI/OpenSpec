# Does agent-facing text in OpenSpec earn its place?

An exploratory audit and replay of 12 historical OpenSpec issues: 122 study sessions and a separate 12-run prose-versus-check probe.

Files here:

- [PREREGISTRATION.md](PREREGISTRATION.md): tasks, arms and decision rules, committed before any run was scored.
- [audit.md](audit.md): what the text is, claim by claim.
- [research.md](research.md): what other people have measured.
- [results/](results): one row per run, paired comparisons, trace facts.
- [lab/](lab): the scripts that produced them.

## What we found

1. **Removing all prose made little difference to hidden-test share and blind quality in this sample.** Regression-free resolution was 18.75% without prose vs 25% with it (24 matched task-and-agent cells). The difference is descriptive, not proof that prose helps or that removing it is safe.
2. **Removing code comments was inconclusive.** That comparison covered four tasks.
3. **A check beat a prose rule 4 to 0.** The contributor guide said to add each new command to the startup test's list. Zero of 8 sessions without a check did it, with or without the prose. Once the test failed with a message that names the fix, 4 of 4 did.
4. **Propose then apply cost 2.25× as much on Claude, with no clear improvement in this replay.** Hidden-test share and blind quality were similar. Regression-free resolution was 18.75% vs 25% (16 matched cells). Nobody reviewed the proposals, so this does not test whether early review catches wrong decisions.
5. **Agents did miss two things that only prose could tell them, and neither shows up in a test.** All 12 merged fixes added a changeset, and 6 updated `docs-lab/`. In the unmodified repo, agents added a changeset in 6 of 36 runs and edited `docs-lab/` in 0. When they did update docs, they edited the old `docs/` tree, 6 times.
6. **A short file fixed that only where it is loaded.** Codex loads `AGENTS.md` and followed it. Claude Code does not load `AGENTS.md`, so the same file did nothing there.
7. **The text that hurt was text that was wrong, not text that was long.** The old `docs/` tree drew every doc edit away from the current one. Nobody opened `README_OLD.md`, the merge plan or the planning tree in 122 runs.

## Scorecard

Each arm is compared with the unmodified repo (arm A) on matched task-and-agent cells. Repetitions are averaged within a cell first. These comparisons are descriptive.

| Arm | Cells | Hidden-test share | Resolved | Blind quality (0 to 10) | Output tokens | Claude cost |
|---|---|---|---|---|---|---|
| Noise floor: A run 2 against A run 1 | 12 | 0.66 vs 0.65 | 0.33 vs 0.33 | 7.04 vs 7.04 | 0.98x | 0.99x |
| C: all prose removed | 24 | 0.54 vs 0.54 | 0.19 vs 0.25 | 7.07 vs 7.27 | 0.93x | 0.98x |
| N: prose and code comments removed | 8 | 0.75 vs 0.75 | 0.25 vs 0.25 | 7.38 vs 7.38 | 1.01x | 1.09x |
| D: no prose except a 42-line guide | 12 | 0.65 vs 0.72 | 0.33 vs 0.38 | 7.58 vs 7.94 | 1.44x | 1.01x |
| F: A plus a 6-line pointer file | 12 | 0.67 vs 0.72 | 0.50 vs 0.50 | 7.83 vs 7.94 | 1.08x | 1.01x |
| W: A plus the OpenSpec workflow | 16 | 0.52 vs 0.50 | 0.19 vs 0.25 | 6.94 vs 6.91 | 1.71x | 2.25x |
| P: A plus the real proposal | 2 | 0.18 vs 0.07 | 0.00 vs 0.00 | 7.00 vs 6.75 | 1.00x | 0.86x |

D against C isolates the guide: the same hidden-test share, 33.3% vs 37.5% regression-free resolution, 2.15× the Codex output tokens, and 1.09× the Claude output tokens. Per-agent tables are in [results/paired.md](results/paired.md).

How to read the columns:

- **Hidden-test share**: of the tests the real fix added that fail before it, the share the agent's patch passes.
- **Resolved (regression-free)**: the build succeeds, at least one fail-to-pass test exists, all fail-to-pass tests pass, and no regressions are recorded in either the changed test files or the rest of the suite.
- **Blind quality**: mean of two judges (Claude Opus 5.5 and Codex gpt-6.2-sol) who saw the issue, the merged fix and the patch, with prose files stripped so the arm could not be read off the diff. The judges agreed to within 0.85 points on average.

## How to use these results

The pre-registered decision rules are in [PREREGISTRATION.md](PREREGISTRATION.md). They are not evidence that the approaches are equivalent. The original scorer counted a successful build and all fail-to-pass tests, but not regressions. After finding the mismatch, we recalculated the stricter outcome described above from the saved data. It also checks regressions outside the changed test files, so treat it as a post-hoc sensitivity analysis, not a new pre-registered result. Eleven of 122 saved runs changed from resolved to not resolved; no runs were repeated.

The strongest practical result here is narrow: one actionable failing check got followed more reliably than one prose rule. The broader choices about docs and workflow remain open.

## Where text helped

- **Pointer to the current docs tree.** With the 6-line pointer, Codex put the `view` doc change in `docs-lab/reference/cli.md`, the file the maintainers edited. Without it, all four baseline runs on that task edited `docs/cli.md`.
- **Changeset rule.** With the 42-line guide, Codex added a changeset in 6 of 6 runs, against 4 of 18 in the baseline.
- **A real proposal on a feature.** On the `version` command, the two runs given the merged proposal passed more hidden tests (0.18 vs 0.07). That task's tests pin an output shape only the proposal describes. Two runs is a lead, not a result.
- **One unexplained case.** On `view-archived`, Codex passed all four hidden tests in 4 of 4 runs that had the repo prose, and one of four in 3 of 3 runs that did not. The traces show no document that explains it, and the spec does not mention archives.

## Where text hurt or was ignored

- **The old docs tree.** `docs/` is still in the repo and reads as current, so agents updated it and left `docs-lab/` alone.
- **Rules in files nobody loads.** The startup-list rule lived in `CONTRIBUTING.md`. Codex opened that file in 6 of 18 baseline runs and Claude in 0. `test/AGENTS.md` told agents to rebuild before CLI tests, and Claude still ran tests against a stale build in 10 of 18 baseline runs.
- **The longer guide cost tokens.** Codex ran 1.9 times the tool calls with the 42-line guide, mostly doing what it said (full suite, lint, changeset), with no change in the result.
- **Stale specs.** About 1 in 4 sampled scenarios disagrees with the code ([audit.md](audit.md)). Agents opened a spec in only 5 of 36 baseline runs, so this did little damage here. It would do more if agents were told to trust specs.
- **Workflow overhead.** Workflow runs wrote 4 to 12 KB of proposal, design, spec delta and tasks per issue, about as much text as code. Claude loaded the propose skill in 8 of 8 runs and the apply skill in 0 of 8, then implemented on its own.

## What agents actually read

Counts are runs out of 18 per agent in the unmodified repo. Full table in [results/trace.csv](results/trace.csv).

| | Claude | Codex |
|---|---|---|
| Looked for `AGENTS.md` | 2 | 18 |
| Opened `CONTRIBUTING.md` | 0 | 6 |
| Opened a spec | 3 | 2 |
| Opened `docs/` (old) | 6 | 6 |
| Opened `docs-lab/` (current) | 0 | 2 |
| Opened archived changes | 0 | 1 |
| Opened planning notes, `README_OLD.md` or the merge plan | 0 | 0 |
| Ran CLI tests on a stale build | 10 | 4 |
| Tool calls before the first edit | 6 | 15 |

A document going unread here is not proof it has no value. These were issue-sized tasks with a clear report. The 1.5 MB change archive and the planning notes may matter for other work, and they matter to people.

## Changes in this PR

Each one is backed by a check or a count above.

| Change | Evidence |
|---|---|
| The startup test fails when a command is missing from its list, and says what to add | Probe: 0 of 8 without the check, 4 of 4 with it. Three commands were already missing |
| The test setup rebuilds `dist/` when `src/` is newer | 14 of 36 baseline runs tested a stale build |
| Root `AGENTS.md` (was empty) now has 3 lines: docs live in `docs-lab/`, user-visible changes need a changeset, where the other rules are | Finding 5 and 6 |
| `CONTRIBUTING.md` and `test/AGENTS.md` describe the two checks instead of asking for the manual step | The rules are now enforced |
| Three specs corrected where code and tests contradict them | [audit.md](audit.md) section 3 |
| `README_OLD.md` removed | No links to it, and it documents commands the CLI deletes as legacy. Still in git history |

Not changed, on purpose: `docs/`, the planning tree, the change archive, the shipped skills.

## Proposals that need a decision

These are supported by the audit and point in the direction of the eval, but they are product calls and are not in this PR.

1. **Reach Claude Code.** `CLAUDE.md` is gitignored, so Claude Code sessions get no repo instructions. A tracked `CLAUDE.md` containing `@AGENTS.md` would close finding 6. It would also change every maintainer's local setup.
2. **Retire or mark `docs/`.** It is the largest source of misdirected edits. Removing it, or a banner on each page, would do more than any instruction.
3. **Move procedure from skill prose into the CLI.** About half the lines in propose and archive tell the agent to do something the CLI could do. The archive skill re-implements `openspec archive`. 38 of 42 skill-text commits since September were fixes to that kind of prose.
4. **Run `openspec validate` inside the planning skills.** Format rules are prose until archive time, although the validator already enforces them.
5. **Make the workflow optional by task size.** In this replay it increased Claude cost without a clear improvement in measured output. A fast path that skips artifacts for bug fixes matches how the contributing guide already treats them.
6. **Decide what a spec is for.** 6 in 10 sampled scenarios restate a test, 1 in 4 is stale, 7 of 47 specs fail `--strict`, and bug fixes are told not to touch them. Either specs become checked (generated from or linked to tests) or they shrink to the intent no test can hold.
7. **Share the block repeated across skills.** One 2,950-byte block appears in 12 skills.

## What we do not know

- **Human value.** Nothing here measures whether a proposal helps a reviewer catch a wrong design before code exists. That is the main claim for the workflow and it is untested.
- **Large features.** 9 of 12 tasks are bug fixes or small features. Outside evidence suggests specs help most on multi-file features ([research.md](research.md)).
- **Small effects.** Quality dropped in 12 of 24 cells and rose in 6 when prose was removed. The sample is too small to establish equivalence or rule out modest effects.
- **Hidden tests favor the maintainers' design.** On feature tasks they import internal names, so every arm scores low. Comparisons within a task are still fair.
- **Training exposure.** The models may have seen OpenSpec source. The fixes are recent, so exposure to these fixes is unlikely.
- **One repo, two agents, one model each.**

## Follow-ups

1. Rerun arm F for Claude with a tracked `CLAUDE.md`, to confirm the pointer works once loaded.
2. Run arms A, W and P on 5 to 8 multi-file features, with a person or a reviewing agent approving the proposal first.
3. After moving archive procedure into the CLI, replay the archive skill evals with the shorter skill.
4. Add a changeset check to CI for PRs that touch `src/`, so that rule also stops depending on prose.

## Method

- **Tasks.** 12 merged fixes from this repo, each checked out at the parent commit with no git history. The prompt is the GitHub issue text.
- **Sessions.** Fresh `claude -p` (Opus 5.5) and `codex exec` (gpt-6.2-sol, high reasoning) in a sandbox with no network, a clean home folder and no user skills or memory. No session opened the real checkout or its history. The only outside paths in the traces are package-manager caches and a session's own tool output.
- **Scoring.** The patch is applied to a clean copy of the parent tree, the test files from the real fix are copied over it, and the full suite runs. Two judges score the patch blind.
- **Probe.** A separate 12-run test of one rule as prose, as a check, and absent ([results/probe.csv](results/probe.csv)).

### Deviations from the pre-registration

- A first partial run was discarded. Sessions lost time on tests that fail only because the sandbox has no network, so every prompt now says so. This was done before any comparison was looked at.
- A second repetition of arm C was added on the six phase 1 tasks.
- Arms D, F, N, W and P ran on subsets of tasks, listed in [results/runs.csv](results/runs.csv).
- Arm N was first scored against the tree with comments, which made every patch fail to apply. The scorer was fixed and the arm rescored.
- Two scores were corrupted by machine load and were rescored. Seven other runs were rescored as a check and did not change.
- Wall-clock time is not reported, because up to eight suites ran at once. Use tokens and tool calls.

### Reproduce

```bash
export LAB=/tmp/agent-text-lab REPO=$(pwd)
L=openspec/explorations/agent-text-validation/lab
sh $L/prepare.sh archive-wrap         # build every arm's tree for one task
sh $L/hidden-baseline.sh archive-wrap # find the tests that fail before the fix
sh $L/run.sh archive-wrap A claude 1  # one session
python3 $L/score.py archive-wrap.A.claude.1
python3 $L/judge.py archive-wrap.A.claude.1 codex
python3 $L/aggregate.py results/runs.csv && python3 $L/compare.py results/runs.csv
```
