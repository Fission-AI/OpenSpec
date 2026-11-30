# Design

## Context

`src/core/project-config.ts` parses config field by field with Zod `safeParse`, warning and dropping bad fields so unrelated commands keep working. `operations.*.guidance` already shows how optional advice reaches `instructions apply|archive` via `loadOperationInputs`. Root resolution (`root-selection.ts`) yields the nearest or store root; pointer-only configs carry `store: <id>`. `instructions` is dispatched in `src/cli/index.ts` with `apply`/`archive` special-cased.

## Goals / Non-Goals

**Goals:**
- Strict, path-addressed validation of `lifecycle:` that is isolated from the lenient loader.
- One shared resolver used by the CLI lookup, `instructions`, and `validate --all`.
- Zero change in output for projects without `lifecycle:`.

**Non-Goals:**
- Policy enforcement (`policy` rejected), shell execution, persisted action state, skill checkpoint prose changes, merging repo and store configs.

## Decisions

1. **Separate module `src/core/lifecycle-config.ts`** exposing `resolveLifecycle(root)` → `{ status: 'absent' | 'valid' | 'invalid', config?, issues? }`. The lenient `readProjectConfig` ignores `lifecycle` entirely so malformed blocks can't affect other commands. Alternative (add to `ProjectConfigSchema`) rejected: its resilient field-by-field behavior would silently drop errors.
2. **Parse with `yaml`'s `parseDocument`** to detect duplicate keys (including repeated top-level `lifecycle:` and duplicate action ids) from document errors/AST, then validate the JS value with a `.strict()` Zod schema plus cross-checks (trigger action references, duplicate `(on, action)`). Zod issues are mapped to config paths like `lifecycle.triggers[1].mode` using the existing `zod-issues.ts` helper. `policy` gets a dedicated message.
3. **Hook validation by explicit lookup**: a `LIFECYCLE_HOOKS` constant for built-ins, and a kebab-segment check for `custom.` hooks (a fixed anchored pattern is part of the contract, not detection).
4. **Normalized output**: `triggers` become per-hook ordered lists `{ id, title, description?, instructions, mode }`, with title defaulting to id.
5. **Root source**: read the config of the resolved root only. If the resolved config is a pointer (`store:`) and the repo config also has `lifecycle:`, return an invalid result with a "move `lifecycle:` into the Store config" issue. Config files are located with `path.join`, supporting `config.yaml` and `config.yml`.
6. **Delivery**: a helper `buildLifecycleOutput(hookGroups, result)` returns `{ lifecycle }`, `{ lifecycleError }`, or `{}`. `instructions create` is added as a new branch in the dispatcher: if `--change` or `--schema` is given, fall through to the artifact path; otherwise run the root-level handler. `apply` maps to before/completed of `change.apply.*`; `archive` likewise; `create` carries `before` only.
7. **CLI**: new `lifecycle` command group with `actions`; errors exit non-zero and never include `actions`. Register in shell completions.
8. **Validate**: `validate --all` appends a `config/lifecycle` item only when the result is not `absent`.

## Risks / Trade-offs

- Strict `parseDocument` handling adds a second YAML parse of config; cost is negligible.
- Duplicate-key detection depends on `yaml` error codes; covered by tests for both top-level and nested duplicates.
- Existing Windows concern: paths come from root resolution and `path.join` only; tests use `path.join` for expectations.
- Skills still say nothing about lifecycle until a follow-up; agents get `handling` text in the JSON instead.
