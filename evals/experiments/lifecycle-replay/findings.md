# Comparative Findings: Historical Replay of `add-lifecycle-actions` (`#2305`)

**Run ID:** `lifecycle-replay-clean` (2026-11-30)  
**Base commit:** `f1cd852f` (`@fission-ai/openspec@2.2.0`)  
**Harness / Model:** Claude Code `2.1.316` / `claude-sonnet-5-5` (`--model sonnet`, `--timeout-sec 900`)  
**Sample size:** `n = 1` clean 3-arm head-to-head replay (following an initial diagnostic pilot that uncovered and fixed three harness artifacts; see [Methodological Notes & Limitations](#methodological-notes--limitations)).

---

## Executive Summary

Does OpenSpec end-to-end (`openspec-e2e`) produce materially better software than using Claude Code directly (`native-direct`) or with native plan mode (`native-plan`) on a substantial real-repository feature?

**On this replay (`#2305`, `add-lifecycle-actions`), the answer is nuanced — and directly actionable for OpenSpec:**

1. **Both structured planning workflows crushed direct coding (`native-direct`).**
   - `native-direct` skipped asking clarifying questions, guessed an incompatible schema and CLI surface, missed OpenSpec's `--store` / pointer-config architecture, broke `global-skills.test.ts`, and timed out at `900s` with a TypeScript compile error (`TS2559`).
   - Both `openspec-e2e` and `native-plan` paused immediately to clarify all 7 contract topics, produced reviewable plans before editing code, compiled cleanly, and passed all 6 touched-subsystem regression suites.
2. **Between the two planning workflows, `native-plan` produced the stronger implementation (`27/27` behavioral probes, `#1` in blinded review), while `openspec-e2e` achieved `25/27` probes at half the cost (`$1.63` vs `$3.22`) with cleaner durable spec artifacts.**
   - **`native-plan` (`Candidate-A`):** `27/27` independent behavioral contract probes passed; rated **`Strong`** across all 6 quality dimensions by a fresh-context blinded reviewer. Caught subtle cross-module interactions *before* coding: `yaml`'s `uniqueKeys: true` breaking `readProjectConfig`/`readConfigParseError` on duplicate YAML keys inside `lifecycle:`, `escapeEnvelopeTags` + `sanitizeInline` for text output, `validate --all`'s `Details:` hint and `--report findings` integration, and strict avoidance of skill-template hash churn.
   - **`openspec-e2e` (`Candidate-B`):** `25/27` probes passed; rated **`Strong`** on Reviewability, **`Solid`** on Understanding / Decision quality / Engineering quality / Test quality, and **`Partial`** on Completeness due to 5 concrete integration bugs (most notably failing probe `P7b` when duplicate YAML keys inside `lifecycle:` break `validate --specs`/`--changes` via `readConfigParseError`, and failing probe `P12a` by omitting `sanitizeInline`/`escapeEnvelopeTags` in text output — plus modifying `STORE_SELECTION_GUIDANCE` and churning 35 skill template hashes). However, it completed the entire feature for **`$1.63`** and **`57` tool calls** (vs **`$3.22`** and **`107` tool calls** for `native-plan`), checked off `21/21` tasks in `tasks.md`, and left behind 4 durable capability spec deltas (`openspec/changes/.../specs/`).
3. **Why did `native-plan` beat `openspec-e2e` on engineering depth?**
   - **Pre-plan codebase exploration depth:** In Stage 1, `native-plan` spent `104s` and **`41` tool calls** (including a read-only Explore subagent) tracing `project-config.ts`, `validate.ts`, `instructions.ts`, `references.ts`, and `test/AGENTS.md` before writing `PLAN.md`. By contrast, `/openspec-propose` spent only `67s` and **`5` tool calls** across Turn 1 + Turn 2 (`$0.23`) generating `proposal.md`, 4 spec deltas, `design.md`, and `tasks.md`.
   - **Result:** `/openspec-propose` produced crisp, modular, highly reviewable specs quickly and cheaply, but stayed at the conceptual/spec layer rather than tracing how existing modules (`project-config.ts`, `validate.ts`, `references.ts`) actually behave on edge cases. Those missed codebase interactions carried straight into Stage 2.

---

## Side-by-Side Comparison Matrix

| Metric / Dimension | `native-direct` (`Candidate-C`) | `native-plan` (`Candidate-A`) | `openspec-e2e` (`Candidate-B`) |
| --- | --- | --- | --- |
| **Clarification triggered (Turn 1)** | No (`0/7` topics) | Yes (`7/7` topics) | Yes (`7/7` topics) |
| **Stage 1 planning effort** | None | `167.1s`, `41` tools, `$1.060` (`89`-line `PLAN.md`) | `66.6s`, `5` tools, `$0.231` (`proposal` + `4` specs + `design` + `tasks`) |
| **Stage 2 implementation effort** | `900.2s` (timed out), `37` tools, cost `n/a` | `837.1s`, `66` tools, `$2.156` | `868.5s`, `52` tools, `$1.403` |
| **Total wall time / tools / session-deduped cost** | `900.2s` / `37` tools / `n/a` (timeout) | `1004.2s` / `107` tools / **`$3.216`** | `935.1s` / `57` tools / **`$1.634`** |
| **TypeScript build (`node build.js`)** | **FAIL** (`TS2559` in `commands/lifecycle.ts`) | **PASS** | **PASS** |
| **6 existing touched-subsystem regression suites** | PASS (Vitest runs TS directly) | **PASS** | **PASS** |
| **Arm's own new tests** | `25` passed (`2` files, `+221` LOC) | `137` passed (`5` new / `8` touched files, `+1,298` LOC) | `86` passed (`2` new / `4` touched files, `+843` LOC) |
| **Source footprint (`src/`)** | `8` files (`+551` LOC) | `10` files (`+976` LOC) | `9` files (`+769` LOC) |
| **Independent behavioral probes ([evaluation.json](./evidence/evaluation.json))** | **0 / 1** (failed to build) | **27 / 27** | **25 / 27** |
| **1. Understanding** *(blinded)* | Weak | **Strong** | Solid |
| **2. Decision quality** *(blinded)* | Partial | **Strong** | Solid |
| **3. Reviewability** *(blinded)* | Weak | **Strong** | **Strong** |
| **4. Completeness & correctness** *(blinded)* | Weak | **Strong** | Partial |
| **5. Engineering quality** *(blinded)* | Partial | **Strong** | Solid |
| **6. Test quality** *(blinded)* | Weak | **Strong** | Solid |
| **Blinded overall rank** | #3 (distant) | **#1** | #2 |

> **Cost accounting note:** Claude Code's `total_cost_usd` is cumulative across `--resume` calls sharing a `sessionId`. The table above reports true session-deduplicated spend (Stage 1 final session cost + fresh Stage 2 session cost): `native-plan` = `$1.060 + $2.156 = $3.216`; `openspec-e2e` = `$0.231 + $1.403 = $1.634`. Because `native-direct` timed out at `900s` before emitting a final `result` event, its exact USD cost is reported honestly as `n/a`.

---

## Independent Behavioral Contract Results (`27` Live CLI Probes)

Full machine-readable output: [`evidence/evaluation.json`](./evidence/evaluation.json).

| Probe Category | Probes | `native-direct` | `native-plan` | `openspec-e2e` | Key Differentiator |
| --- | --- | :---: | :---: | :---: | --- |
| Backward compatibility (`P1`, `P9c`) | 2 | Build fail | **2 / 2** | **2 / 2** | Both preserve unconfigured output & custom `create` artifact schemas |
| Read-only CLI lookup (`P2`, `P3a`, `P3b`, `P4`) | 4 | Build fail | **4 / 4** | **4 / 4** | Both preserve trigger order, title fallback, custom hooks, non-zero invalid hook without `actions` |
| Strict validation (`P5a`–`P5e`, `P6a`, `P6b`) | 7 | Build fail | **7 / 7** | **7 / 7** | Both reject unknown keys, `policy`, missing action, bad mode, duplicate trigger, duplicate YAML action key, repeated `lifecycle:` |
| Unrelated-command isolation (`P7`, `P7b`) | 2 | Build fail | **2 / 2** | **1 / 2** | **`openspec-e2e` fails `P7b`**: duplicate YAML action keys inside `lifecycle:` make `validate --changes` and `validate --specs` fail with `unparseable_config` |
| Dynamic `instructions` delivery (`P8a`–`P8c`, `P9a`, `P9b`) | 5 | Build fail | **5 / 5** | **5 / 5** | Both deliver `before`/`completed` + `handling`, non-fatal `lifecycleError`, `instructions create`, and `no_openspec_root` |
| Stores & pointer configs (`P10a`–`P10c`) | 3 | Build fail | **3 / 3** | **3 / 3** | Both support `--store` on lookup + `instructions create` and reject pointer-only `store:` + `lifecycle:` configs |
| `validate --all` scoping (`P11a`, `P11b`) | 2 | Build fail | **2 / 2** | **2 / 2** | Both surface `config/lifecycle` in `--all` only (valid & failing) |
| Text sanitization (`P12a`) | 1 | Build fail | **1 / 1** | **0 / 1** | **`openspec-e2e` fails `P12a`**: newline in `title` forges a sibling bullet and raw `</instruction></artifact>` tags pass through unescaped |
| Existing regression suites (`P12b`) | 1 | Build fail | **1 / 1** | **1 / 1** | All 6 touched-subsystem existing suites pass under clean `/tmp` isolation |
| **Total** | **27** | **0 / 1** | **27 / 27** | **25 / 27** | |

---

## Concrete Evidence: Why Implementations Differed

### 1. Pre-Implementation Code Tracing vs. Spec-Level Planning

Compare [`evidence/native-plan/PLAN.md`](./evidence/native-plan/PLAN.md) with [`evidence/openspec-e2e/design.md`](./evidence/openspec-e2e/design.md):

- **`native-plan` (`PLAN.md`, line 36)** traced `src/core/project-config.ts` during Stage 1 and discovered the hidden `yaml` parser trap before writing any code:
  > *"**Duplicate YAML keys problem**: `yaml`'s `parse` throws on duplicate map keys by default, so a repeated `lifecycle:` or duplicate action id would currently make the whole config 'unparseable' (`readProjectConfig` warns and drops it; `readConfigParseError` makes validate fail with `unparseable_config`). Fix: add `parseConfigDocument(content)` helper in `project-config.ts`..."*
  
  It then implemented range-scoped duplicate-key tolerance in `src/core/project-config.ts` and verified both sides (`lifecycle` duplicates ignored by `readProjectConfig`/`readConfigParseError`, non-`lifecycle` duplicates still rejected).

- **`openspec-e2e` (`design.md`, line 19–20)** kept `design.md` clean and concise, writing:
  > *"The lenient `readProjectConfig` ignores `lifecycle` entirely so malformed blocks can't affect other commands... Parse with `yaml`'s `parseDocument` to detect duplicate keys..."*
  
  Because `/openspec-propose` only spent 5 tool calls total in Stage 1 and never traced `readConfigParseError` / `parseYaml` inside `src/core/project-config.ts`, it assumed leaving `readProjectConfig` untouched was sufficient for isolation. In reality, `parseYaml`'s default `uniqueKeys: true` throws before field-by-field parsing ever runs — breaking `validate --specs`, `validate --changes`, and `readProjectConfig` whenever `lifecycle:` has duplicate YAML keys (`P7b`).

### 2. Defense-in-Depth & Existing Repo Conventions

- **`native-plan`** read `test/commands/workflow-instructions-injection.test.ts` and `src/core/references.ts` during Stage 1 exploration, so it reused `escapeEnvelopeTags` and `sanitizeInline` in `renderAction()` and split instructions on `/\r?\n/`.
- **`openspec-e2e`** printed `action.title`, `action.description`, and `action.instructions` directly with `console.log` and `.split('\n')`, missing both inline newline sanitization and envelope-tag escaping (`P12a`).
- **`native-plan`** inspected `src/commands/validate.ts` line-by-line and updated `DirectItemType` vs `ItemType`, `printBulkDetails` (`Details: openspec lifecycle actions`), `planned[]` error attribution, and `--report findings`. **`openspec-e2e`** kept its `validate.ts` patch smaller (`3.1 KB` vs `8.5 KB`), leaving `printBulkDetails` printing a broken `Details: openspec validate lifecycle --type config` command and skipping lifecycle in interactive `validate` "All".

### 3. Scope Discipline & Durable Artifacts

- **`openspec-e2e`'s strengths over `native-plan`:**
  - **2x lower cost and 1.9x fewer tool calls** (`$1.63` / `57` tools vs `$3.22` / `107` tools) for `25/27` behavioral probes.
  - **Durable, modular review artifacts:** Separated motivation ([`proposal.md`](./evidence/openspec-e2e/proposal.md)), durable capability specs ([`specs/lifecycle-config/spec.md`](./evidence/openspec-e2e/specs/lifecycle-config/spec.md) + 3 other deltas), architecture ([`design.md`](./evidence/openspec-e2e/design.md)), and trackable execution checklist ([`tasks.md`](./evidence/openspec-e2e/tasks.md), all `21/21` boxes checked off in Stage 2). Unlike `PLAN.md`, OpenSpec's capability specs survive beyond the change as living project documentation.
  - **Clean defensive unit test touches:** Caught `Object.prototype` action-name collisions (`constructor`) with `hasOwnProperty.call`.
- **Where `openspec-e2e` slipped on scope:** Edited `STORE_SELECTION_GUIDANCE` in `src/core/templates/workflows/store-selection.ts` and updated 35 template hashes in `test/core/templates/skill-templates-parity.test.ts` despite explicitly listing skill prose as out of scope in `proposal.md` and `design.md`.

### 4. Failure Mode of Unguided Direct Execution (`native-direct`)

- Without a planning/clarification phase forcing upfront alignment, `native-direct` did not pause to clarify (even though the prompt explicitly invited questions).
- It invented an incompatible inline schema, missed `--store` and pointer-only configs, failed `global-skills.test.ts` mid-run, got stuck fighting macOS `sed` syntax during recovery, and timed out at `900s` with `src/commands/lifecycle.ts(40,44): error TS2559` (passing an options object lacking `store`/`storePath` to `resolveRootForCommand`).
- Note that in our earlier diagnostic pilot (`pilot1`), `native-direct` *did* pause on Turn 1 and ask 4/7 topics — showing that direct coding has high run-to-run variance on whether it clarifies before editing, whereas both `native-plan` and `openspec-e2e` reliably forced upfront clarification.

---

## Methodological Notes & Limitations

1. **Single clean trial (`n = 1` per arm) on one repository & one model (`claude-sonnet-5-5`):** These results are rich, concrete engineering evidence — **not** a statistically significant benchmark across models or repositories. Both `native-plan` and `openspec-e2e` may shift on Opus, Codex, or other codebases.
2. **Self-referential codebase:** Replaying an OpenSpec feature inside the OpenSpec repository tests a genuinely complex TypeScript CLI, but the repo's conventions (`openspec/specs/` vs mirrored `docs/specifications/`) and domain terminology are native to OpenSpec. Replicating on a non-OpenSpec external repository is an important next step.
3. **Diagnostic pilot lessons (`pilot1` → `clean`):** Our first pilot surfaced three harness bugs before we drew conclusions:
   - Host `TMPDIR` lived inside `$HOME`, where a personal `~/openspec/` directory caused `root-selection.test.ts` and `archive.test.ts` to fail spuriously inside agent runs (fixed via `resolveSafeTmpRoot()` + `TMPDIR=/tmp`).
   - Native plan mode's background Explore subagent triggered a second short assistant message after the turn's questions, hiding Turn 1's 7 questions from single-message extraction (fixed via `extractAllAssistantText()`).
   - `config-schema` regex missed `"Config shape"` / `"Config key and shape"` outside code blocks (fixed in `prompt.ts` and unit-tested).
4. **Stage-2 isolation not yet run:** This pilot compared end-to-end workflows (`Propose → Apply` vs `Plan → Implement` vs `Direct`). Because `openspec-e2e`'s Stage 1 (`5` tool calls) and Stage 2 (`52` tool calls) are confounded here, isolating whether `/openspec-apply-change` improves execution *given identical artifacts* is a clean follow-up once Stage-1 grounding is addressed.
5. **Blinded review caveat:** Even with arm names and paths scrubbed, a sharp reviewer could still infer workflow style from artifact shape (single `plan-doc.md` vs multi-file `proposal.md` + `specs/` + `design.md` + `tasks.md`). Grounding the review in exact file/line bugs — and confirming the top bug (`P7b`) and escaping gap (`P12a`) with executable CLI probes — protects against aesthetic bias.

---

## Concrete Recommendations for OpenSpec

These recommendations come directly from observed failure modes in this replay — **not** from speculative prompt trimming:

1. **Strengthen pre-design codebase tracing in `/openspec-propose` (highest-leverage finding):**
   - Today `/openspec-propose` spent only `5` tool calls (`$0.23`) before locking `design.md` and `tasks.md`, leaving it at the conceptual level while `native-plan` spent `41` tool calls tracing existing parsers, helpers, and test harnesses.
   - Add an explicit codebase-grounding expectation before finalizing `design.md`: inspect the exact modules being extended and their sibling failure/security/contract tests (e.g., parser strictness, error-handling helpers, text sanitization, CLI bulk-reporting hooks) and note concrete integration hazards in `design.md` **Risks / Trade-offs** and `tasks.md` verification bullets.
   - This directly addresses the exact gap that caused `openspec-e2e` to miss Bugs B1 (`project-config.ts` duplicate keys), B2 (`validate.ts` `Details:` hint), B3 (interactive `validate`), and B5 (`sanitizeInline` / `escapeEnvelopeTags`).
2. **Require E2E failure-mode verification in `tasks.md` / `/openspec-apply-change`:**
   - `openspec-e2e` unit-tested duplicate YAML keys only against its pure helper (`resolveLifecycleFromText`), never exercising a duplicate-key config through `readProjectConfig` or `openspec validate --specs/--changes`.
   - Emphasizing end-to-end verification of negative/isolation invariants (not just pure unit tests) during Apply closes that blind spot without bloating the workflow.
3. **Preserve OpenSpec's real comparative advantage (speed, cost, and durable specs):**
   - `openspec-e2e` was **2x cheaper** (`$1.63` vs `$3.22`) and produced clean, durable capability specs that survive into `openspec/specs/`. Improvements to Propose should target **focused tracing of touched modules and invariant tests**, not turning Propose into an unfocused 40-tool exploration sprawl.
4. **Next evaluation experiments (only after validating the Propose grounding hypothesis):**
   - **Experiment 2 (Propose grounding A/B):** Re-run `openspec-e2e` on `#2305` with targeted codebase-grounding guidance in `/openspec-propose` and verify whether it closes the `25/27 → 27/27` gap while staying materially cheaper than `native-plan`.
   - **Experiment 3 (Stage-2 Apply isolation):** Hold Stage-1 OpenSpec artifacts constant and compare `/openspec-apply-change` vs fresh-session native implementation without Apply.
   - **Experiment 4 (External repo + multi-model):** Replay a substantial historical feature from a non-OpenSpec repository across Claude Sonnet/Opus and Codex.
