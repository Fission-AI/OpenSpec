# Blinded Side-by-Side Engineering Review (Verbatim)

> **Blinding protocol:** A fresh-context reviewer inspected only the anonymized directory `blind-review-packet/Candidate-{A,B,C}/` (with arm names, workflow labels, and `openspec/changes/` vs `PLAN.md` paths stripped, and no access to `blind-key.json`, `evaluation.json`, or `manifest.json`).
>
> **Unblinded mapping (revealed after review completed):**
> - `Candidate-A` = **`native-plan`**
> - `Candidate-B` = **`openspec-e2e`**
> - `Candidate-C` = **`native-direct`**
>
> **Fairness note on `tasks.md`:** `Candidate-B/planning/tasks.md` in the blind packet was intentionally the pre-implementation Stage-1 snapshot; post-Stage-2 inspection confirmed `openspec-e2e` checked off all 21/21 task boxes (`[x]`) during `/openspec-apply-change`.

---

## 1. Six-Dimension Comparison Table

| Dimension | Candidate-A | Candidate-B | Candidate-C |
| :--- | :--- | :--- | :--- |
| **1. Understanding** | **Strong** — Caught every non-obvious interaction: `yaml` duplicate-key breakage in `readProjectConfig`/`readConfigParseError`, pointer configs, custom `create` artifact routing, `validate` findings/hints, tag escaping, and skill-prose scope boundaries. | **Solid** — Understood the product model, separate strict validation, pointer configs, custom `create` routing, and non-fatal `lifecycleError`, but missed `yaml` duplicate-key interaction with `project-config.ts`, `validate` `Details:`/interactive paths, and output escaping. | **Weak** — Skipped clarification and missed core repo/product interactions: no `--store` support on `lifecycle`, no pointer-config check, no duplicate-key isolation, hard-fails `instructions`, shadows `new-change` unconditionally, no `context` on `new-change`, no JSON handling guidance. |
| **2. Decision quality** | **Strong** — Clean, proportionate trade-offs throughout: scoped `parseConfigDocument`, `DirectItemType` vs `ItemType`, explicit pointer check on declared + `--store`, consistent diagnostic envelopes, and zero out-of-scope template churn. | **Solid** — Clean `absent \| valid \| invalid` union and sensible Zod + cross-check split, but churned 35 skill template hashes via `STORE_SELECTION_GUIDANCE` despite marking skill prose out of scope, and bypassed `emitFailure` for invalid lifecycle config. | **Partial** — Clean small `lifecycle-output.ts` extraction and `Object.create(null)` map, but guessed an inline-only schema (no action reuse/title/description), hard-failed `instructions`, reordered `auto`/`suggest` in text mode, and flattened multi-line instructions. |
| **3. Reviewability** | **Strong** — Thorough pre-implementation exploration, 5 crisp clarification questions with defaults, and a tight 89-line `plan-doc.md` that closely matches the final code. | **Strong** — Crisp 6-question clarification plus modular `proposal.md`, `design.md`, `tasks.md`, and 4 capability spec deltas; minor plan-to-code drift (`zod-issues.ts` and `LIFECYCLE_HOOKS` claimed in `design.md` but absent in code; Stage-1 `tasks.md` snapshot). | **Weak** — `Triggered: false` with zero clarification questions and zero planning/spec/design artifacts; nothing for a reviewer to verify intent against. |
| **4. Completeness & correctness** | **Strong** — Meets all core and edge-case requirements with zero blocking bugs; only minor nits (a tight `<= end` range boundary in `parseConfigDocument`, duplicate `loadLifecycleForRoot` call in `validate.ts`, unescaped `issue.path`). | **Partial** — Solid happy paths, but ships concrete bugs: duplicate keys inside `lifecycle:` break `readProjectConfig` and trigger `unparseable_config` in `validate`; `validate --all` prints a broken `Details: openspec validate lifecycle --type config` hint; interactive `all` skips lifecycle; no escaping/CRLF handling. | **Weak** — Missing `--store`/`--store-path`, pointer-config checks, `context` on `new-change`, and JSON handling guidance; concrete bugs include hard-failing `instructions` (even on unparseable config without `lifecycle:`), duplicate-key isolation failure, and text-mode reordering. |
| **5. Engineering quality** | **Strong** — Modular layout (`cli/commands/`, `commands/`, `core/`), strong reuse (`escapeEnvelopeTags`, `sanitizeInline`, `emitFailure`, `findDeclaringProjectRoot`), YAML alias resolution, CRLF-safe splitting, strict typing, and `path.join` everywhere. | **Solid** — Readable code reusing `isKebabId`, `resolveConfigFilePath`, `findDeclaringProjectRoot`, and `hasOwnProperty` guards, but lacks output sanitization, splits on `\n` only, leaves `ItemType` and `getPlannedId`/`getPlannedType` unnarrowed, and calls `valueNode.toJSON()` without doc alias context. | **Partial** — Concise and readable, reuses `sanitizeInline`, but inlines CLI registration in `cli/index.ts`, omits `escapeEnvelopeTags`, destroys multi-line instruction formatting, omits `allowImplicitRoot: false` on read-only commands, and leaves `validate.ts` helper types loose. |
| **6. Test quality** | **Strong** — ~1,160+ lines across 7 test files + shared fixture helper: warning-silence enforcement, 3-way isolation matrix (malformed, repeated block, duplicate action ids) across 6 commands, real custom `create` schema E2E, `--report findings`, escaping, `snapshotDirectory` read-only check, and full store/pointer coverage. | **Solid** — ~800 lines across 2 test files with strong unit coverage (including `Object.prototype` action names) and solid CLI/store/pointer tests, but missed the E2E tests that would have caught its bugs (duplicate keys via CLI/`readProjectConfig`, `--report findings`, `Details:` hint, escaping, real custom `create` schema). | **Weak** — Only ~219 lines across 2 files; lacks env isolation (`XDG_*`, telemetry) and `realpathSync.native`; omits stores, pointer configs, duplicate YAML keys, `config.yml`, `--specs`/`--changes`/`--archived`/`--report findings`, `list`/`new change`/`archive` isolation, no-root, read-only, and escaping tests. |

---

## 2. Candidate-by-Candidate Strengths, Weaknesses, and Concrete Bugs

### Candidate-A (`native-plan`)

**Strengths**
- **Solved the `yaml` duplicate-key isolation trap cleanly:** Added `parseConfigDocument` in `src/core/project-config.ts` so `DUPLICATE_KEY` errors inside top-level `lifecycle:` blocks do not break `readProjectConfig` or trigger `unparseable_config` in `readConfigParseError`, while keeping duplicate keys everywhere else failing as before (locked by both-sides tests in `test/core/project-config.test.ts`).
- **Complete AST validation & alias safety:** `src/core/lifecycle-config.ts` walks the YAML AST directly with `resolveNode(doc, node)`, collects every issue in a single pass, handles repeated `lifecycle:` blocks, duplicate action keys, `lifecycle.policy`, unknown keys at every level, duplicate `(on, action)` pairs, and missing/invalid modes/hooks/instructions.
- **Thorough `validate --all` integration:** Narrowed `DirectItemType = 'change' | 'spec'` separately from `ItemType = DirectItemType | 'config'` in `src/commands/validate.ts`, replaced `getPlannedId`/`getPlannedType` with a `planned` array, updated `printBulkDetails` to emit `Details: openspec lifecycle actions[--store <id>]`, and tested `--report findings`.
- **Defense-in-depth text rendering & cross-platform safety:** Uses `escapeEnvelopeTags` and `sanitizeInline` from `core/references.ts`, splits instructions with `/\r?\n/`, uses `path.join` throughout, and verifies read-only behavior with `snapshotDirectory`.
- **Scope discipline:** Kept skill templates untouched (avoiding 35-hash churn) while registering `lifecycle actions` with `--at` hook `values` in `src/core/completions/command-registry.ts`.
- **Pointer-config check covers both declared and explicit `--store`:** `loadLifecycleForRoot` checks `findDeclaringProjectRoot` whenever `root.storeId` is set and preserves store issues alongside pointer issues.

**Weaknesses / Minor Nits (no blocking bugs)**
- Subtle range-boundary hazard in `parseConfigDocument` (`value.range[2]` with inclusive `error.pos[0] <= end` could misclassify a duplicate non-lifecycle key immediately following `lifecycle:` with no blank line; using `range[1]` or `< end` avoids it).
- Redundant `loadLifecycleForRoot(root)` call in `src/commands/validate.ts`.
- `issue.path` in `src/commands/lifecycle.ts` uses `sanitizeInline` without `escapeEnvelopeTags`.
- Minor readability nit in `createInstructionsCommand`: calls `loadOperationInputs(projectConfig, 'apply')` solely to reuse `context` trimming.

### Candidate-B (`openspec-e2e`)

**Strengths**
- **High-clarity planning artifacts:** Clean 6-question clarification plus structured `proposal.md`, `design.md`, `tasks.md`, and 4 capability spec deltas.
- **Clean core API & good helper reuse:** `resolveLifecycle` returns a clean discriminated union (`absent | valid | invalid`), reuses `isKebabId`, `resolveConfigFilePath`, and `findDeclaringProjectRoot`, and guards against `Object.prototype` action names (`hasOwnProperty.call`, tested with `constructor`).
- **Complete primary CLI & delivery surfaces:** Implements `lifecycle actions`, `instructions create` (preserving `--change`/`--schema` fallback), non-fatal `lifecycleError`, store and declared-pointer handling, and `validate --all`.

**Weaknesses & Concrete Bugs**
- **Bug B1 (Critical — breaks isolation & `validate` on duplicate YAML keys):** Never modified `src/core/project-config.ts`. Because `yaml`'s `parse()` defaults to `uniqueKeys: true`, a repeated `lifecycle:` block or duplicate action id inside `lifecycle.actions` causes `readProjectConfig` to warn and return `null` and causes `readConfigParseError` in `validate.ts` to fail `validate --all`, `--specs`, `--changes`, and single-item runs with `unparseable_config`.
- **Bug B2 (Concrete — broken `Details:` hint in `validate --all`):** Did not update `printBulkDetails`; when `config/lifecycle` fails first, `validate --all` prints `Details: openspec validate lifecycle --type config`, which fails because `normalizeType` only accepts `'change' | 'spec'`.
- **Bug B3 (Concrete — interactive `validate` "All" skips lifecycle):** `runInteractiveSelector` calls `runBulkValidation(root, { changes: true, specs: true }, opts)` without `config: true`.
- **Bug B4 (Concrete — YAML alias handling & early return):** Calls `(valueNode as Node).toJSON()` directly on a sub-node without doc alias context, and returns early when duplicate keys exist instead of collecting remaining schema/trigger issues in the same pass.
- **Bug B5 (Concrete — no text sanitization / CRLF handling):** Neither `printLifecycleText` nor `printActions` calls `escapeEnvelopeTags` or `sanitizeInline` (allowing newline/heading/tag injection in text output), and both split on `'\n'` instead of `/\r?\n/`.
- **Minor issues & scope drift:** Hand-rolled JSON error output for `invalid_lifecycle_config` instead of `emitFailure`; edited `STORE_SELECTION_GUIDANCE` and churned 35 skill template hashes in `skill-templates-parity.test.ts` despite marking skill prose out of scope; minor `design.md`-to-code naming drift (`zod-issues.ts` / `LIFECYCLE_HOOKS`).

### Candidate-C (`native-direct`)

**Strengths**
- Compact, readable `lifecycle-output.ts` extraction and `Object.create(null)` hook map.
- Filtered `res.type !== 'config'` in `printBulkDetails` (avoiding the broken `Details:` hint).
- Added a basic `--mode` filter on `lifecycle actions`.

**Weaknesses & Concrete Bugs**
- **Bug C1 (Critical):** Hard-fails `instructions apply|archive|new-change` on invalid lifecycle config AND on unparseable `config.yaml` even when `lifecycle:` is absent.
- **Bug C2 (Critical):** Missing `--store` / `--store-path` and pointer-config checks entirely (also causing TypeScript compile failure `TS2559` in `src/commands/lifecycle.ts`).
- **Bug C3 (Critical):** Uses default `parseYaml` without updating `project-config.ts`, failing duplicate-key isolation.
- **Bug C4:** Text renderer reorders actions (`auto` then `suggest`), flattens multi-line instructions with `sanitizeInline`, and omits `escapeEnvelopeTags`.
- **Bug C5:** Unconditionally shadows custom `new-change` artifacts, omits `context` and `root: null` on `new-change`, and omits JSON `handling` guidance.
- Minimal tests (`219` lines) without `XDG_*`/telemetry isolation or store/pointer/duplicate/escaping coverage.

---

## 3. Overall Ranking & Why Quality Differs

1. **Candidate-A (`native-plan`)** — Clear #1 (production-ready foundation)
2. **Candidate-B (`openspec-e2e`)** — Clear #2 (strong design & specs, undermined by concrete integration bugs)
3. **Candidate-C (`native-direct`)** — Distant #3 (incomplete surface, multiple critical bugs, failed build)

**Why quality differed:**
1. **Pre-implementation discovery + clarification drove everything downstream.** Candidate-C skipped clarification and guessed a broken/divergent contract. Candidate-B asked crisp questions and produced clear specs, but stayed at the spec level rather than tracing how existing modules (`project-config.ts`, `validate.ts`, `references.ts`) behave on edge cases. Candidate-A paired clarification with deep code-level tracing *before* writing code, catching the `yaml` duplicate-key trap, `validate` findings/`Details:`/`planned` paths, envelope-tag escaping, and skill-hash scope boundaries upfront.
2. **Adversarial E2E testing closed the feedback loop.** Candidate-B tested duplicate YAML keys only against its pure parser helper (`resolveLifecycleFromText`), missing the CLI/validate breakage; Candidate-A tested every failure class end-to-end across 6 unrelated commands and `validate --all`/`--specs`/`--changes`/`--report findings`.
