# Tasks

## 1. Lifecycle config module

- [ ] 1.1 Add `src/core/lifecycle-config.ts` with hook constants, types, and the `absent|valid|invalid` resolver
- [ ] 1.2 Parse via `parseDocument`; detect duplicate keys and repeated `lifecycle:` blocks
- [ ] 1.3 Add strict Zod schema, path-mapped issues, dedicated `policy` message, cross-checks (missing action, duplicate `(on, action)`)
- [ ] 1.4 Normalize triggers per hook in declared order with title defaulting to id
- [ ] 1.5 Resolved-root loading (repo, store, `config.yml`), pointer-config-with-lifecycle error
- [ ] 1.6 Unit tests for every validation scenario, plus malformed lifecycle not affecting `readProjectConfig`

## 2. CLI lookup

- [ ] 2.1 Add `src/commands/lifecycle.ts` and register `lifecycle actions [--at] [--store] [--json]`
- [ ] 2.2 Text and JSON output; invalid hook/config exits non-zero without `actions`
- [ ] 2.3 Add completion registry entries
- [ ] 2.4 Tests: single hook, all hooks, empty, invalid hook, invalid config, `--store`

## 3. Instructions delivery

- [ ] 3.1 Add `buildLifecycleOutput` helper and attach to `instructions create|apply|archive --json` (and text output)
- [ ] 3.2 Add `instructions create` root-level handler with `root: null` / `no_openspec_root` and `--store`; preserve `--change/--schema` custom artifact path
- [ ] 3.3 Tests: with actions, invalid config non-fatal, unconfigured output identical (snapshot)

## 4. Validate

- [ ] 4.1 Add `config/lifecycle` item to `validate --all` only
- [ ] 4.2 Tests: valid, invalid, absent, and `--specs/--changes/single` unchanged

## 5. Isolation, docs, and cross-platform

- [ ] 5.1 Tests that `list`, `status`, `archive` work with malformed `lifecycle:`
- [ ] 5.2 Document the `lifecycle:` config and command in docs
- [ ] 5.3 Use `path.join` in tests; verify on Windows CI
- [ ] 5.4 Run `pnpm build`, `pnpm test`, and `openspec validate --all`
