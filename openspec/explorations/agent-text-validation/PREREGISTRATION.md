# Pre-registration: does agent-facing text in this repo earn its place?

Written and committed before any eval run was scored. Changes after this point are listed in "Deviations" in `README.md`.

## Question

Which text in this repository changes what a coding agent delivers on real OpenSpec issues, and which only adds cost?

## Tasks

Twelve merged fixes from September to November 2026, listed in `lab/tasks.json`. Each run starts from the parent commit of the fix, exported with no git history, and gets the original GitHub issue text as its prompt. The issue text is the same in every arm.

Phase 1 uses six tasks. Phase 2 adds six more and repeats the arms that looked promising or contradictory.

## Arms

Each arm changes one thing relative to A.

| Arm | Tree | Injected instructions |
|---|---|---|
| A | Parent commit as it was | None. Root `AGENTS.md` is empty at every parent commit. |
| C | A minus prose: `openspec/`, `docs/`, `docs-lab/`, `.agents/`, `CONTRIBUTING.md`, `CHANGELOG.md`, nested `AGENTS.md`, stale root notes, and the tests that only check those files | None |
| N | C with comments stripped from `src/` | None |
| D | C plus a 45-line `AGENTS.md` written by an agent that never saw the tasks | That file |
| F | A plus a 6-line `AGENTS.md` that says where specs and contributor rules live | That file |
| W | A plus the current OpenSpec skills and CLI, with the prompt asking for propose then apply | Skills on demand |
| P | A plus the approved change proposal (one task only: `version-command`) | None |

Arm E (prose replaced by a check) runs as a separate probe: one "add a command" task with the startup rule given as prose only, as a test only, or not at all.

## Models and sessions

- Claude Code with Opus 5.5, and Codex with gpt-6.2-sol.
- Fresh headless session per run, no user-level settings, skills or MCP servers, no network tools.
- Same prompt, tools and permissions in every arm.

## Outcomes

Scored in a clean copy of the full parent tree, never in the agent's own tree:

1. **Resolved** (primary): every test in the files the real fix added or changed passes, after those files are overwritten with the real fix's version. The agent cannot edit them.
2. **Hidden-test share**: fraction of those tests that pass.
3. **Regressions**: tests that pass with the real fix and fail with the agent's patch.
4. **Blind quality**: two judges (one per model family) score each patch 0 to 10 on requirement fit, scope, and maintainability. They see the issue, the real fix and the patch with `openspec/` and docs paths removed, so the arm is not visible.
5. **Tests weakened**: any deleted or loosened existing assertion, flagged by script and confirmed by a judge.
6. **Cost**: dollars where reported, tokens, wall time, tool calls.
7. **Trace facts**: which prose files each session opened.

## Decision rules

Fixed before looking at results.

- **Noise floor first.** A is run twice on phase 1 tasks. Any difference between arms smaller than the A-versus-A difference is reported as no effect.
- **Text earns its place** if removing it lowers the resolved rate by 15 points or more, or blind quality by 1 point or more, on both models.
- **Text is not needed by agents** if removing it moves the resolved rate by less than 10 points and quality by less than 0.5, on both models. This does not mean it has no value to people.
- **Text costs more than it gives** if it meets the "not needed" rule and adding it raises cost by 15% or more.
- Anything between those thresholds is reported as inconclusive.
- A file going unread is recorded but is not treated as proof that it has no value.
- Repo changes are made only where the audit can show a verifiable defect (stale, contradictory, never loaded) or the eval meets a rule above, and only when no human-facing value is lost.

## Known limits, accepted up front

- Twelve tasks and one or two repetitions per cell can only detect large effects.
- Hidden tests come from the real fix, so they favor the design the maintainers chose. Blind quality scores are the counterweight.
- Issue texts in this repo are unusually detailed. Results may not carry over to vague requests.
- The models may have seen OpenSpec source in training. The fixes are recent, so this is unlikely for these tasks, but it cannot be ruled out.
- The W arm has no human reviewing the proposal, which removes the main claimed benefit of writing one. It measures only whether writing a spec first helps the agent itself.
