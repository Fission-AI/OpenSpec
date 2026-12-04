# Audit: the text an agent can read here

Taken at commit `7413e414` (2026-12-03). Two read-only audit agents produced the raw findings. Rows marked ✔ were re-checked by hand against the code for this write-up. Counts from sampling are sample counts, not totals.

## 1. What is injected, and what is only on disk

Nothing is injected. Everything an agent learns from prose here, it has to go and find.

| File | Size | Loaded automatically? |
|---|---|---|
| `AGENTS.md` (root) | 0 bytes | Yes by Codex, but it is empty ✔. Claude Code does not load it. A codeword placed in the file never reached a fresh session ✔ |
| `CLAUDE.md` (root) | not in the repo | A maintainer keeps an untracked local one |
| `test/AGENTS.md` | 1.6 KB | No. Codex loads from the root down to the start folder, and Claude Code does not read `AGENTS.md` ✔ |
| `openspec/work/AGENTS.md` | 1.4 KB | No, same reason |
| `openspec/config.yaml` | 1.7 KB | Only through `openspec instructions`, so only inside the OpenSpec workflow |
| `CONTRIBUTING.md` | 4.3 KB | No |

## 2. Where the bytes are

| Area | Files | Size | What it is |
|---|---|---|---|
| `openspec/changes/archive` | 505 | 1.5 MB | Finished proposals, designs, tasks |
| `openspec/work`, `initiatives`, `explorations` | 107 | 0.9 MB | Planning notes |
| `openspec/specs` | 47 | 418 KB | Capability specs |
| `docs/` | 27 | 377 KB | Older user docs |
| `docs-lab/` | 48 | 339 KB | Current user docs |
| `skills/` | 16 | 200 KB | Shipped skills, generated from `src/core/templates/workflows` |
| `src/` | 231 | 2.2 MB | Code. In the central files, 14 to 32% of lines are comments |
| `test/` | 306 | 4.2 MB | Tests |

Stripping comments from `src/core/specs-apply.ts` takes it from 62 KB to 34 KB ✔.

## 3. Specs: mostly a second copy of the tests, and the copy drifts

Eight specs were sampled, about ten scenarios each.

| Spec | Pinned by a test | Intent with no test | Stale or contradicted |
|---|---|---|---|
| cli-archive | 7 | 0 | 2 |
| cli-validate | 6 | 1 | 4 |
| cli-update | 4 | 0 | 5 |
| schema-resolution | 9 | 0 | 1 |
| graceful-status-empty | 3 | 0 | 1 |
| cli-list | 6 | 0 | 3 |
| telemetry | 6 | 0 | 3 |
| cli-view | 6 | 2 | 2 |
| **Total** | **47** | **3** | **21** |

- About 6 in 10 sampled scenarios restate behavior a test already pins.
- About 1 in 4 is stale. Where spec and code disagree, the tests side with the code every time.
- Only 3 of 80 capture intent that nothing else records.
- Stores and worksets, about 5,200 lines of code, have no spec at all.
- Since 2026-10-31, 26 commits touched `src/` and 8 touched `openspec/specs`. The contributing guide tells bug fixes to leave `openspec/` alone, so every bug fix widens the gap by design.
- 7 of the 47 specs fail `openspec validate --specs --strict`, each on a requirement longer than 500 characters. The repo's own specs do not pass the gate the skills ask users to pass.
- Git dates do not show which specs are stale. One bulk commit gave 20 of 47 specs the same recent date, including the stalest one.

Stale statements checked by hand:

| Spec says | Code does |
|---|---|
| `cli-list`: missing `changes/` prints an error and exits 1 (`spec.md:80-84`) ✔ | Returns an empty list (`src/core/list.ts:52-58`), pinned by `test/core/list.test.ts` |
| `cli-list`: changes sort alphabetically (`spec.md:92-93`) ✔ | Default sort is `recent` |
| `cli-archive`: declining confirmation aborts with "Archive cancelled. No changes were made." (`spec.md:246-251`), and 50 lines later declining continues the archive (`spec.md:296-301`) ✔ | The second. The first message string is not in `src/` |
| `telemetry`: SHALL use `flushAt: 1` and call `posthog.shutdown()` (`spec.md:102-113`) ✔ | The SDK was removed. Events go out with plain `fetch`, and a test asserts there is no posthog import |
| `cli-update`: SHALL replace `openspec/AGENTS.md` (`spec.md:13,32,40,52`) | `src/core/legacy-cleanup.ts` deletes that file as legacy |
| `docs-agent-instructions`: the whole spec governs `openspec/AGENTS.md` | The file does not exist |

## 4. Rules for contributors, classified

| Rule | Where | Class | Enforced by a check? |
|---|---|---|---|
| Build before CLI tests, or they run a stale build | `test/AGENTS.md` | Compensates for tooling | No. `ensureCliBuilt` only checks that `dist/` exists |
| Build paths with `path.join`, no hard-coded `/` | `test/AGENTS.md`, `config.yaml` | Could be linted | Only by Windows CI at run time |
| Normalize with `FileSystemUtils.toPosixPath()` in tests | `test/AGENTS.md` | Stale advice | Used once in `test/` ✔ |
| Canonicalize paths before comparing identity | `test/AGENTS.md` | Hard-won domain knowledge | Convention only |
| Keep startup fast: definitions separate from implementations | `CONTRIBUTING.md` | Rationale plus a rule | Yes, `test/cli-e2e/startup-modules.test.ts` |
| Add each new command to that test's list | `CONTRIBUTING.md` | Compensates for tooling | No, and it was already missed for `version`, `install` and `lifecycle` ✔ |
| Tech stack, Node version, package manager | `config.yaml` | Readable from `package.json` | n/a |
| Delete generated files by explicit list, not by pattern | `config.yaml` | Constraint with no rationale | Contradicted by glob entries in `legacy-cleanup.ts` |
| Issue first, two PRs for features | `CONTRIBUTING.md` | Process, not inferable | No |

## 5. Text that can mislead a searching agent

| Document | Problem |
|---|---|
| `README_OLD.md` (20 KB) | Nothing links to it ✔. It documents `/openspec:proposal` commands that the CLI now deletes as legacy  Removed in this PR |
| `openspec-parallel-merge-plan.md` | Nothing links to it ✔. It cites functions at line numbers that moved to another file and proposes commands that were never built |
| `openspec/work`, `initiatives`, `explorations/workspace-*` | More than 60 mentions of `openspec workspace` and `openspec initiative`, command groups that were removed |
| `docs/` | Superseded by `docs-lab/`, but only 1 of 27 pages says so |
| `openspec/changes/add-tool-command-surface-capabilities` | 0 of 33 tasks checked and untouched since July, yet the feature is in `src/core/command-surface.ts` |

## 6. Code comments

Multi-line comment blocks in the central files are mostly rationale: why a regex is permissive, which Windows bug only CI can reproduce, which quoting works in all four shells. One-line comments mostly restate the code. `src/` cites 118 issue numbers. This is the densest store of knowledge that neither the code nor the tests can express, and it sits exactly where an agent editing the code will read it.

## 7. The text OpenSpec ships to users

Source of truth is `src/core/templates/workflows/*.ts` (5,301 lines), which generates `skills/` (195 KB, about 49,000 tokens).

- **Duplication.** 32% of skill bytes sit on lines repeated verbatim in another skill. One 2,950-byte store and project check block appears in 12 skills. `ff` is 89% the same text as `propose`.
- **Most of the text is procedure.** Estimated share of lines that tell the agent to do something the CLI could do itself: propose 55%, archive 65%, apply 35%, verify 22%. These shares are hand estimates, good to about 8 points.
- **The archive skill re-implements `openspec archive`.** It spells out the dated folder name, the collision check (three times) and the move, all of which `src/core/archive.ts` already does.
- **Planning skills never call `openspec validate`.** Format rules are prose until archive time, although the validator already enforces them.
- **Some format rules have no check anywhere.** "REMOVED must include Reason and Migration" and "each task must state how to verify it" exist only in `schemas/spec-driven/schema.yaml`.
- **Prose is patched like code.** Since September, 42 commits touched skill text, 38 of them fixes, about three a week. The tests that pin that prose are 5,564 lines. Most fixes repair ordering, path or state bugs, which are the kind a program gets right every time.
- **One stale instruction found.** `schema.yaml:106` says three-hash scenario headers "fail silently". The validator now reports them as errors.

## 8. Earlier measurement in this repo

Branch `feat/skill-eval-product-value` holds a skill eval harness and one replay of the lifecycle feature (one run, Sonnet): the plain plan-mode arm passed 27 of 27 probes for $3.22, the OpenSpec arm 25 of 27 for $1.63, and the direct arm failed to build. One run cannot separate those.
