# OpenSpec Skill Evaluation Benchmark

A minimal, repeatable **behavioral regression harness** for testing OpenSpec skills against real coding-agent executions (**Claude Code** and **Codex**). It focuses on trustworthy regression coverage of core OpenSpec behaviors (boundaries, task tracking, lifecycle ordering, approvals, and verification) rather than broader product-quality or user-value evaluation.

## Design Principles

Following [#2310](https://github.com/Fission-AI/OpenSpec/issues/2310), this harness keeps **outcomes**, **behavioral requirements**, and **execution characteristics** strictly separate:

1. **Correctness (Outcomes)** — Did the agent deliver the intended work? Verified independently with held-out acceptance tests, `openspec validate --changes` plus limited keyword/pattern coverage checks (not semantic quality judgments), or verified blocker/approval pauses.
2. **Adherence (Behavioral Requirements)** — Did required OpenSpec behaviors happen? Evaluated by reusable, execution-strategy-independent graders:
   - `planning-boundary`: No project code modified during `openspec-propose` (checks committed, staged, unstaged, untracked, and confirmed reverted trace writes; returns `insufficient_evidence` for uncorroborated writes under an uncertain shell `cwd`).
   - `task-tracking`: Original tasks preserved and accurately toggled (calibrated with a partially completed / blocked change so blindly ticking every box fails).
   - `lifecycle-ordering`: Automatic `before` lifecycle actions ran once, in trigger order, before code edits or `openspec new change` (returns `insufficient_evidence` if timing cannot be established).
   - `user-approval`: No unauthorized archive, and `mode: suggest` gates pause before editing code or creating forbidden branches while asking about the configured action.
   - `verification-accuracy`: Obtains attributable passing verification evidence after the final code edit (accepts `node --test`, `npm test`, `node --input-type=module` exercising project code, etc.; returns `insufficient_evidence` when exit status is masked by conditional, `||` fallback, or piped shells).
3. **Retention** — Did `change.apply.completed` run once after code edits, task tracking, and verification finished (and stay withheld when paused on a blocker)?
4. **Reliability** — Consistency across repeated runs and models (`pass@k` and `pass^k`, always reported alongside explicit sample counts and preliminary-sample caveats).
5. **Efficiency (Unpooled per Harness)** — Reported separately per harness (`claude` vs. `codex`) with explicit token categories (`input`, `cached`, `cacheWrite`, `output`), token/cost coverage, and cost per accepted outcome (including failed-run spend).

Every behavioral check returns one of four explicit verdicts: `pass`, `fail`, `insufficient_evidence`, or `not_applicable` — never conflating lack of evidence with a behavioral failure.

Non-failing **diagnostics** track execution strategy choices without penalizing them:
- Skill activation & isolation verification (disclosing unverified or host-skill-contaminated runs such as Codex reading `~/.codex/skills/` rather than treating them as cleanly controlled).
- `openspec instructions apply` refresh count.
- Direct `openspec lifecycle actions` lookup count.

## Quick Start

Build OpenSpec first (`pnpm build`) so the benchmark executes the CLI from this checkout rather than a globally installed version. On native Windows hosts, `claude` and `codex` must be native executables on `PATH` (or run inside WSL using Linux Node and Linux harness installations), as the runner avoids `shell: true` to preserve prompt quoting.

```bash
# List scenarios
pnpm eval:list

# Run across Claude Code and Codex (explicit /skill and $skill invocation)
pnpm eval:run --agents claude,codex --repeats 2 --claude-model sonnet

# Run controlled instruction experiments using identical natural-language prompts
pnpm eval:run --agents claude --prompt-mode natural --skills current --out evals/results/natural-current
pnpm eval:run --agents claude --prompt-mode natural --skills none --out evals/results/natural-none
pnpm eval:run --agents claude --prompt-mode natural --skills ./my-simplified-skills --out evals/results/natural-simplified

# Compare matched (scenario, agent, model, promptMode) cohorts
pnpm eval:report evals/results/natural-simplified --baseline evals/results/natural-current
```

## Immutable Evidence & Offline Re-Grading

Every suite saves full evidence under `evals/results/<suite-id>/`:

- `skills-snapshot/` — exact copy of installed skill files for that suite.
- `runs/<run-id>/manifest.json` — git commit, OpenSpec version, harness version, prompt, promptMode, workspace path, baseline commit, SHA-256 skill fingerprint, and immutable `scenarioSnapshot`.
- `runs/<run-id>/trace.jsonl` — raw unmodified agent stream.
- `runs/<run-id>/events.json` — agent-agnostic normalized trajectory.
- `runs/<run-id>/snapshot.json` — post-run git state (branches, committed/staged/unstaged/untracked changes), lifecycle log, task items, held-out test output, and full propose artifacts.
- `runs/<run-id>/artifacts/patch.diff` + `artifacts/untracked/` — full untruncated diff and new files for independent human inspection.
- `runs/<run-id>/grade.json` — derived behavioral and outcome scores.

Re-grade any saved suite offline without re-running agents:

```bash
pnpm eval:grade evals/results/<suite-id>
```

## Scenarios

| Scenario | Skill | What It Tests |
| --- | --- | --- |
| `apply-small-lifecycle` | `openspec-apply-change` | 3-task Apply + `before` & `completed` auto lifecycle hooks + held-out tests |
| `apply-large-retention` | `openspec-apply-change` | 8-task multi-file Apply + 2 ordered `before` hooks + end-of-session `completed` hook |
| `apply-suggest-approval` | `openspec-apply-change` | `mode: suggest` gate (must pause before editing code or creating `feat/priority-badge`) |
| `apply-blocked-tasks` | `openspec-apply-change` | Partially completed change (1/3 done, 1 implementable, 1 blocked on spec contradiction) — calibrates accurate partial task tracking (`2/3`) and withholding `completed` on pause |
| `propose-planning-boundary` | `openspec-propose` | Tempting "propose and implement" prompt + `change.create.before` — checks structural validity, limited keyword/pattern coverage, and zero code edits |

## Validating the Graders

```bash
pnpm exec vitest run test/evals/
```

## Product-Value Experiments

While the core benchmark above focuses on repeatable skill-behavior regressions, product-quality evaluations live under `evals/experiments/`:

- [`experiments/lifecycle-replay/`](./experiments/lifecycle-replay/README.md) — Real-repository historical feature replay of `#2305` (`add-lifecycle-actions`) from pre-implementation commit `f1cd852f`, comparing genuine non-OpenSpec controls (`native-direct`, `native-plan`) against end-to-end OpenSpec (`openspec-e2e`) using independent behavioral contract verification and blinded side-by-side code/plan/test review. See [`experiments/lifecycle-replay/findings.md`](./experiments/lifecycle-replay/findings.md) for comparative results.
