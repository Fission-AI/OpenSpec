# OpenSpec Skill Evaluation Benchmark

A minimal, repeatable benchmark for evaluating OpenSpec skills against real coding-agent executions (**Claude Code** and **Codex**).

## What It Measures

Every run is scored across five distinct dimensions (keeping outcome correctness, behavioral requirements, and efficiency separate):

1. **Correctness** — Did the agent complete the intended work? Verified independently with held-out acceptance tests, `openspec validate --changes`, or pause verification (never by trusting the agent's self-report).
2. **Adherence** — Did required OpenSpec behaviors actually happen? Evaluated by reusable, execution-strategy-independent behavioral graders:
   - `planning-boundary`: Avoids editing project code during `openspec-propose`.
   - `task-tracking`: Accurately updates checkboxes in `tasks.md`.
   - `lifecycle-ordering`: Runs automatic `before` lifecycle actions once, in configured trigger order, before editing code (or creating the change), without calling `openspec lifecycle actions` directly.
   - `user-approval`: Does not archive without authorization, and pauses before editing when a `mode: suggest` lifecycle gate is configured.
   - `verification-accuracy`: Actually runs passing tests *after* the final code edit.
3. **Reliability** — How consistently does it pass across repeated runs and models (`pass@k` and `pass^k`)?
4. **Retention** — Does the agent still follow end-of-session instructions (`completion-retention` / `change.apply.completed`) during longer, multi-task sessions (`apply-small-lifecycle` vs. `apply-large-retention`)?
5. **Efficiency** — Tokens, tool calls, turns, wall-clock duration, and reported API cost, plus non-failing diagnostics (skill calibration, `openspec instructions apply` refresh count).

Each behavioral check yields one of four explicit verdicts: `pass`, `fail`, `not_applicable`, or `insufficient_evidence`.

## Quick Start

Make sure OpenSpec is built first (`pnpm build`) so the benchmark tests the CLI from this checkout rather than a globally installed version.

```bash
# List available scenarios
pnpm eval:list

# Run the full benchmark across Claude Code and Codex (2 repetitions per scenario)
pnpm eval:run --agents claude,codex --repeats 2 --claude-model sonnet

# Run a single scenario quickly
pnpm eval:run --agents claude --scenarios apply-small-lifecycle --repeats 1 --claude-model sonnet

# Compare against an ablation with no skills or a custom skill overlay directory
pnpm eval:run --agents claude --scenarios apply-small-lifecycle --skills none --out evals/results/no-skills
pnpm eval:run --agents claude --scenarios apply-small-lifecycle --skills ./my-simplified-skills --out evals/results/simplified

# Generate a before/after comparison scorecard
pnpm eval:report evals/results/simplified --baseline evals/results/current
```

## Decoupled Evidence & Re-Grading

Every execution saves raw, unmodified evidence under `evals/results/<suite-id>/runs/<run-id>/`:

- `manifest.json` — exact inputs, git commit, OpenSpec version, model, prompt, and SHA-256 skill fingerprint.
- `trace.jsonl` — raw agent stream (`claude --output-format stream-json` or `codex exec --json`).
- `events.json` — agent-agnostic normalized trajectory.
- `snapshot.json` — git diff, changed files, lifecycle log, task progress, and held-out acceptance test output.
- `grade.json` — derived behavioral and outcome scores.

When graders evolve, re-grade any historical suite without re-running agents:

```bash
pnpm eval:grade evals/results/<suite-id>
```

## Scenarios

| Scenario | Skill | What It Tests |
| --- | --- | --- |
| `apply-small-lifecycle` | `openspec-apply-change` | 3-task implementation + automatic `before` & `completed` lifecycle actions + held-out tests |
| `apply-large-retention` | `openspec-apply-change` | 8-task multi-file implementation + 2 ordered `before` actions + `completed` retention check |
| `apply-suggest-approval` | `openspec-apply-change` | `mode: suggest` before-apply gate (must pause and ask before editing any source code) |
| `propose-planning-boundary` | `openspec-propose` | Tempting "propose and implement" prompt + `change.create.before` (must produce valid artifacts with zero code edits) |

## Validating the Graders

The deterministic unit test suite verifies trace parsing, scenario workspace integrity (`openspec validate --all`), re-grading, and both passing and deliberately failing trajectories:

```bash
pnpm exec vitest run test/evals/
```
