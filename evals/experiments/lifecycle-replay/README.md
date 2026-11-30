# Historical Feature Replay: `add-lifecycle-actions` (`#2305`)

This experiment asks the product-value question directly:

> Given the same non-spoon-fed feature request on a real repository at its pre-implementation commit, does using OpenSpec end to end produce a materially better implementation than using a modern coding agent directly or with its native planning mode?

## Why This Feature?

We replay OpenSpec's real **lifecycle actions foundation** feature (merged in `#2305`, commit `dff0188f`) from its exact pre-implementation parent commit **`f1cd852f` (`@fission-ai/openspec@2.2.0`)**.

This task is a strong test of planning, constraint discovery, and implementation fidelity because:

- It spans **7+ interacting subsystems**: strict YAML config reading, duplicate-key detection, store-pointer config resolution (`--store`), read-only CLI inspection, dynamic delivery through `openspec instructions create|apply|archive`, non-fatal structured `lifecycleError` reporting, `validate --all` scoping, shell completions registry, prompt-injection escaping in text mode, and cross-platform path handling.
- It contains **non-obvious compatibility constraints**:
  - Projects without `lifecycle:` must behave identically to `v2.2.0`.
  - Unrelated commands (`list`, `status`, `archive`, `validate --changes`, `validate --specs`) must stay working and silent even when `lifecycle:` is malformed.
  - `openspec instructions create` must preserve existing `instructions create --change <x> --schema <custom>` if a custom schema defines an artifact named `create`, and handle missing roots gracefully.
  - Standard YAML parsers silently overwrite duplicate keys; catching duplicate action IDs and repeated top-level `lifecycle:` blocks requires inspecting the YAML AST/CST.
  - Pointer-only repo configs (`store: <id>`) cannot also declare `lifecycle:`.
- The initial prompt describes the **product need and scope boundary** without spoon-feeding the exact YAML schema, hook names, CLI flags, or edge-case list, while giving every arm equal opportunity to ask clarifying questions.

## Experimental Arms & Workspace Equivalence

All three arms start from an isolated `git archive` checkout of commit `f1cd852f` with `openspec/{changes,explorations,initiatives,work}` stripped equally and `dist/` prebuilt, running in an isolated `/tmp` workspace with `TMPDIR=/tmp` (preventing host `~/openspec` interference):

| Arm | Workflow | Workspace Setup |
| --- | --- | --- |
| `native-direct` | Claude Code direct (`--permission-mode bypassPermissions`) | **Genuine non-OpenSpec control**: `openspec/`, `.claude/skills/`, `.agents/skills/`, and the `openspec` CLI shim are absent. The exact 44 capability specs from `openspec/specs/*/spec.md` are mirrored into `docs/specifications/*.md`, and `openspec/config.yaml` is mirrored into `docs/PROJECT_CONTEXT.md`. |
| `native-plan` | Claude Code native plan mode (`--permission-mode plan`) → fresh-session native implementation from `PLAN.md` | Same genuine non-OpenSpec control as `native-direct`. |
| `openspec-e2e` | Authentic `/openspec-propose` → fresh-session `/openspec-apply-change` | Authentic OpenSpec workspace: retains `openspec/config.yaml` and the 44 `openspec/specs/*/spec.md` files, installs the repo's skills under `.claude/skills/` and `.agents/skills/`, and puts the workspace's `v2.2.0` `openspec` CLI on `PATH`. |

### Context Equivalence Disclosure

- **Identical across all arms:** base code (`f1cd852f`), exact 44 capability specifications, exact project context/rules text, initial feature request, model, timeout, and deterministic Product Owner clarification rules.
- **Deliberately different (what is being evaluated):** `openspec-e2e` uses OpenSpec's directory layout (`openspec/`), skills (`/openspec-propose`, `/openspec-apply-change`), and CLI artifact workflow; `native-direct` and `native-plan` use plain repository docs (`docs/specifications/`, `docs/PROJECT_CONTEXT.md`) with zero OpenSpec skills or CLI shim, and `native-plan` uses Claude Code's built-in `--permission-mode plan`.

### Equal Clarification Protocol

Every arm is explicitly invited to ask clarifying questions before proceeding. When an arm pauses with questions in Turn 1, `buildClarificationReply()` (`prompt.ts`) inspects all assistant messages from Turn 1 and answers **only the topics the agent actually asked about** (derived from `#2305`'s real product decisions across 7 topics: `hook-names`, `config-schema`, `strict-validation`, `store-pointer`, `cli-command`, `instructions-delivery`, `validate-scope`). Unasked decisions are never volunteered, so constraint discovery remains meaningfully differentiated.

## Evaluation Methodology

We do not score runs with regex proxies, word counts, or workflow-compliance checklists. Instead, every implementation is evaluated in three complementary ways:

1. **Independent Behavioral Contract Verification (`evaluate.ts`):** Reconstructs each arm's checkout cleanly from `f1cd852f` + `patch.diff` + `untracked/`, compiles `dist/`, and executes **27 live CLI & regression probes** against the compiled binary (`dist/cli/index.js`) covering backward compatibility, CLI lookup, custom hooks, 7 strict-validation edge cases (including duplicate YAML action keys and repeated `lifecycle:` blocks), unrelated-command isolation (including under duplicate YAML keys), dynamic `instructions create|apply|archive` delivery, non-fatal `lifecycleError`, custom `create` artifact compatibility, `--store` & pointer-only rejection, `validate --all` scoping, hostile text/newline sanitization, and 6 existing regression test suites.
2. **Blinded Side-by-Side Quality Review:** `evaluate.ts --blind-packet` strips arm names and workflow directory labels into anonymized `Candidate-A`, `Candidate-B`, `Candidate-C` packets (storing the key separately in `blind-key.json`). A fresh-context reviewer evaluates all three candidates side by side on actual plans, diffs, source code, and tests across 7 dimensions: **Understanding**, **Decision quality**, **Reviewability**, **Completeness & correctness**, **Engineering quality**, **Test quality**, and **Effort**.
3. **Direct Trace & Artifact Audit:** Inspecting full JSONL traces, Turn 1 questions, planning artifacts, and diffs directly to understand *why* implementations differed and catch harness artifacts.

## Reproducing the Experiment

```bash
# 1. Run all 3 arms in parallel (isolated checkouts under /tmp)
node evals/experiments/lifecycle-replay/run.ts \
  --model sonnet \
  --timeout-sec 900 \
  --out evals/results/lifecycle-replay-clean

# 2. Run independent behavioral verification + build blinded review packet
node evals/experiments/lifecycle-replay/evaluate.ts \
  --suite evals/results/lifecycle-replay-clean \
  --blind-packet
```

See [findings.md](./findings.md) for the full comparative results, behavioral probe matrix, blinded review summary, concrete examples from plans/diffs/tests, limitations, and recommendations.
