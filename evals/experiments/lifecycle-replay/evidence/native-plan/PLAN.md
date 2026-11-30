# Lifecycle actions foundation (`lifecycle:` in openspec/config.yaml)

## Context
Teams want repeatable project-level agent instructions attached to change-lifecycle hooks, split into actions an agent runs automatically (`auto`) vs. proposes for user confirmation (`suggest`). This slice is the **foundation only**: strict config loading, a read-only lookup command, dynamic delivery through `openspec instructions`, and `validate --all` reporting. Out of scope: policy enforcement, native shell execution, persistent action state, rewriting skill checkpoint prose. Projects without `lifecycle:` must behave byte-for-byte as today (no new JSON keys, no new output, no new warnings).

## Contract (decisions from the user)

### Hooks (constant `LIFECYCLE_BUILTIN_HOOKS`)
`change.create.before`, `change.apply.before`, `change.apply.completed`, `change.archive.before`, `change.archive.completed`.
Custom hooks: `custom.<seg>(.<seg>)*` where each segment is kebab-case (`[a-z0-9]+(-[a-z0-9]+)*`). Custom hooks need no separate declaration; any well-formed `custom.*` id is valid in a trigger.

### Config
```yaml
lifecycle:
  actions:                       # map: kebab-case action id -> definition
    run-lint:
      title: Lint                # optional; defaults to the action id
      description: ...           # optional
      instructions: |            # required, non-empty (after trim)
        Run `pnpm lint` and fix findings.
  triggers:                      # ordered array
    - on: change.apply.before    # built-in or custom.* hook
      action: run-lint           # must exist in actions
      mode: auto                 # required: suggest | auto
```
- OpenSpec never executes `instructions`; they are agent-facing text.
- Trigger order within a hook is preserved (file order).
- `lifecycle:` absent/null ⇒ not configured (no output change). Present-but-empty (`{}`) counts as "present" for `validate --all` and is valid.

### Strict validation (all collected, each with a config path, e.g. `lifecycle.triggers[2].mode`)
Reject: unknown keys at every level (top, action, trigger); `policy` with a dedicated message ("`lifecycle.policy` is not supported yet"); non-kebab action ids; duplicate action ids including duplicate YAML map keys; repeated `lifecycle:` top-level blocks; duplicate `(on, action)` trigger pairs; trigger referencing a missing action; invalid hook id (not built-in, not a well-formed `custom.*`); invalid/missing `mode`; empty/missing/non-string `instructions`; wrong container types (`actions` not a map, `triggers` not an array, trigger not a map); non-string title/description. Error text includes valid hook list / valid modes and a `fix`.

### Isolation from unrelated commands
`list`, `status`, `archive`, `validate --specs/--changes`, `new change`, artifact instructions etc. keep working with a malformed `lifecycle:` and emit no lifecycle warnings. Consequences:
- `readProjectConfig` neither parses nor warns about `lifecycle`.
- **Duplicate YAML keys problem**: `yaml`'s `parse` throws on duplicate map keys by default, so a repeated `lifecycle:` or duplicate action id would currently make the *whole* config "unparseable" (`readProjectConfig` warns and drops it; `readConfigParseError` makes validate fail with `unparseable_config`). Fix: add `parseConfigDocument(content)` helper in `project-config.ts` using `parseDocument(content, { uniqueKeys: false })`; it re-raises the same errors as today **except** duplicate-key errors whose position lies inside a top-level `lifecycle` key/value range. Use it in `readProjectConfig`, `readConfigParseError`, and the lifecycle reader. Duplicates elsewhere keep today's behavior. Tests lock both sides.

### Roots / stores
- Lifecycle is read from the **resolved root's** config only (`root.path`); no repo+store merge. `--store <id>` on `lifecycle actions` and `instructions create`.
- Pointer config: when the resolved root `source === 'declared'` (repo config has `store: <id>`), also inspect the declaring repo config (reuse `findDeclaringProjectRoot` in `src/core/root-selection.ts`, or `readStorePointer`/`classifyOpenSpecDir`); if that file declares `lifecycle:`, produce a lifecycle error at `lifecycle` : "move `lifecycle:` into the Store config at <store config path>". Raised wherever lifecycle is evaluated (lookup command, instructions `lifecycleError`, validate). Applies only to declared-pointer resolution, not explicit `--store` (nothing to inspect, per "resolved root only") — confirm during implementation whether explicit `--store` from inside a pointer repo should also flag it; default: yes, if a declaring repo is found from cwd.

### CLI: `openspec lifecycle actions [--at <hook>] [--store <id>] [--json]` (read-only)
- `--at <hook>` + `--json` ⇒ `{ hook, root, actions }`; `actions` = `[{ id, title, description?, instructions, mode }]` in trigger order (title defaults to id). Valid hook with no triggers ⇒ `actions: []`, exit 0.
- No `--at` ⇒ all configured hooks that have triggers, each with its actions (JSON `{ hooks: [{ hook, actions }], root }`; hooks listed in first-trigger order). No lifecycle configured ⇒ empty list, exit 0.
- Invalid `--at` hook or invalid lifecycle config ⇒ non-zero exit; JSON is the single-document status envelope (`failWithError`, codes `invalid_lifecycle_hook`, `invalid_lifecycle_config` with `issues[]` and `fix`), **no `actions` key**, so errors never look like empty matches. No root ⇒ `no_openspec_root` error. Text output groups per hook, shows `[auto]`/`[suggest]`, instruction text through `escapeEnvelopeTags`/`sanitizeInline` from `core/references.ts`.
- Registered in `src/cli/index.ts` as a `lifecycle` command group (lazy import, `--store`, hidden `--store-path`, `failWithError` pattern), implementation `src/commands/workflow/lifecycle.ts` (or `src/cli/commands/` per peers such as `context.ts`).

### CLI: `openspec instructions create [--store <id>] [--json]`
- New reserved branch in the `instructions` action (`src/cli/index.ts` ~L821), beside `apply`/`archive`. Routing rule: `artifact === 'create'` and **neither `--change` nor `--schema` given** ⇒ lifecycle create instructions; if either is given ⇒ existing artifact path (preserves a custom schema's `create` artifact). Document this.
- Output (JSON): `{ context?, lifecycle?, lifecycleError?, root }` — project `context` (via `loadOperationInputs`-style trimming) alongside lifecycle for the `change.create.before` hook only (`before` group; `completed` not applicable to create).
- No root exists (`allowImplicitRoot: false`): do not create anything; JSON `{ root: null, status: [{ severity:'error', code:'no_openspec_root', ... }] }`, non-zero exit (mirrors `new change` failure payload style: `failWithError` with `payload: { root: null }`).

### `lifecycle` / `lifecycleError` on `instructions create|apply|archive --json`
- Shape: `lifecycle: { before: LifecycleAction[], completed: LifecycleAction[], handling: string[] }`. For create only `before` is meaningful (omit `completed` or empty — decide: include only groups with hooks relevant to the command; apply→`change.apply.before/completed`, archive→`change.archive.before/completed`). `handling` = short fixed guidance (auto: do it as part of the step; suggest: propose and wait for explicit user confirmation; OpenSpec does not run or enforce these; one source constant `LIFECYCLE_HANDLING_GUIDANCE`, no per-config text).
- `lifecycle` omitted when no lifecycle block or no triggers for that command's hooks. Invalid config ⇒ non-fatal `lifecycleError: { issues: [{path,message}], fix }`, rest of the output unaffected, exit 0; `lifecycle` absent in that case. Both omitted when `lifecycle:` is not configured.
- Text mode: add a `### Lifecycle` section (before/completed subsections, `[auto]`/`[suggest]` labels, escaped) or a `### ⚠️ Lifecycle configuration error` section listing issues + fix, only when applicable. Artifact (non-apply/archive/create) instructions untouched.
- Fresh read every invocation (no caching), from the resolved root.
- Archive instruction path currently calls `readProjectConfig` directly (`instructions.ts` ~L879); add the lifecycle read there. Apply uses `loadRootConfigContext` (~L88) — extend it or call the lifecycle reader alongside.

### `openspec validate --all`
- After the existing parse gate in `src/commands/validate.ts` (L121-141) and within `runBulkValidation`, only when both `changes` and `specs` scopes are set (`--all`) and `lifecycle:` is present in the root config: add one `BulkItemResult` `{ id: 'lifecycle', type: 'config', valid, issues: [{level:'ERROR', path, message}], durationMs }`; counted in `totals`, new `byType.config` entry (present only in that case), failing ⇒ exit 1. Valid-and-present ⇒ passes (`✓ config/lifecycle`).
- Not run for `--changes`, `--specs`, single-item, `--archived`. Not present when `lifecycle:` absent ⇒ identical output/JSON/empty-case ("No items found to validate." only when nothing at all — a present lifecycle item makes the queue non-empty).
- Contract updates: extend `ItemType` to include `'config'`; `summarizeType`, `printBulkDetails` (hint line for config items: `Details: openspec lifecycle actions`), `--report findings` projection (`projectValidationFindings`, `printFindingsReport`, scope `all`) must handle `config`; update `cli-validate.md` findings contract explicitly (spec forbids invented fields without a contract update). The pointer-config problem also surfaces here.
- Use `Promise`-queue entry like the others (so a thrown reader error becomes a failed item).

## Implementation steps
1. `src/core/lifecycle-config.ts` (new): constants (`LIFECYCLE_BUILTIN_HOOKS`, `LIFECYCLE_MODES`, id/hook regexes, `LIFECYCLE_HANDLING_GUIDANCE`), types, `readLifecycleConfig(root): { present: boolean; config?: LifecycleConfig; issues: LifecycleIssue[] }` working on the `parseDocument` AST (to see duplicate keys, repeated `lifecycle:`), `resolveLifecycleForHooks(config, hooks)`, `LifecycleConfigError` (carries `diagnostic` with code/fix/issues), and pointer-config check. Warning-silent, never throws on bad content; unreadable/unparseable YAML ⇒ treated as not present (validate's own gate handles those).
2. `src/core/project-config.ts`: add `parseConfigDocument`; swap into `readProjectConfig` and `readConfigParseError` (behavior otherwise identical).
3. `src/commands/workflow/lifecycle.ts` + registration; `instructions create` branch, `lifecycle`/`lifecycleError` plumbing in `instructions.ts`, types in `shared.ts` (`ApplyInstructions`, `ArchiveInstructions`, new `CreateInstructions`).
4. `validate.ts` changes above.
5. Shell completion registry (`src/core/completions`): add `lifecycle` command/flags if commands are enumerated there (check `cli-completion` tests).
6. Docs/specs: new `docs/specifications/lifecycle-actions.md` (config contract, hooks, strictness, stores, no-enforcement/no-execution); updates to `cli-artifact-workflow.md` (instructions create/apply/archive fields), `cli-validate.md` (config/lifecycle item, findings contract), `docs/customization.md` and `docs/cli.md` (command + config section), skills/doc-claims tests if they enumerate commands. Use product-behavior language per `docs/PROJECT_CONTEXT.md`; include Windows scenario only where paths are shown (config path in messages uses `path.join`).

## Tests (vitest; `pnpm run build` first)
- `test/core/lifecycle-config.test.ts`: valid; absent/null/empty; every rejection class above with exact paths; `policy` message; duplicate action key; repeated `lifecycle:`; duplicate `(on, action)`; missing action ref; bad hook (`custom.Foo`, `custom.`, `change.foo`); mode missing/invalid; title default; trigger order; multi-error collection; unparseable YAML ⇒ not present.
- `test/core/project-config.test.ts` additions: malformed lifecycle ⇒ no `console.warn`, other fields still load; duplicate `lifecycle:` keys don't make config unparseable; duplicate non-lifecycle keys behave as before; `readConfigParseError` ignores lifecycle duplicates only.
- `test/commands/lifecycle.test.ts` (CLI via `runCLI`): `--at` each hook, auto/suggest, order, empty, no `--at` listing, invalid hook / invalid config (no `actions` key, exit 1), no root, `--store` (store config used, repo config ignored), pointer config with `lifecycle:` ⇒ move-to-store error, read-only (tree unchanged), injection escaping.
- `test/commands/lifecycle-instructions.test.ts`: `instructions create` (routing with/without `--change`/`--schema`; custom schema with `create` artifact still works; no root payload), `lifecycle` grouping + `handling`, `lifecycleError` non-fatal, omission when unconfigured (deep-equal to baseline JSON), live edits without regen, text sections, `--store`.
- Validate tests: `--all` with valid/invalid lifecycle (text, JSON `byType.config`, exit codes), absent ⇒ unchanged, `--changes`/`--specs`/single-item/`--archived` unaffected with broken lifecycle, `--report findings` handling; existing `validate-unparseable-config` stays green.
- Isolation test: `list`, `status`, `archive` (dry fixtures), `new change`, artifact `instructions` succeed with clean stderr under a broken lifecycle block.
- Cross-platform: fixtures via `path.join`; path-in-message assertions normalized per `test/AGENTS.md`.

## Verification
`pnpm run build && pnpm exec vitest run test/core/lifecycle-config.test.ts test/core/project-config.test.ts test/commands/lifecycle*.test.ts test/commands/validate*.test.ts`, then `pnpm test` and lint/typecheck. Manual in a temp project: valid block → `openspec lifecycle actions --at change.apply.before --json`, `openspec instructions create|apply|archive --json`, `openspec validate --all`; then break it (unknown key, `policy`, duplicate action, repeated block) and confirm lookup fails loudly, instructions carry `lifecycleError`, validate exits 1, while `list`/`status` stay silent; finally a project with no block diffed against `main` output.

## Remaining judgment calls (will default as noted unless told otherwise)
- No `--at` listing JSON shape `{ hooks: [{hook, actions}], root }`.
- Explicit `--store` run from inside a pointer repo that declares `lifecycle:` also reports the move-to-store error.
- `lifecycle.handling` appears only inside `lifecycle` (not with `lifecycleError`).
