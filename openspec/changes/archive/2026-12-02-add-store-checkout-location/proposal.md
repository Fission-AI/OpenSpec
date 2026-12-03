## Why

A store id maps to one registered folder per machine. Every Git worktree of a project that points at the store therefore plans in the same folder, so parallel work mixes, and `--store <id>` run inside a second checkout of the store jumps to the registered one. See [#2336](https://github.com/Fission-AI/OpenSpec/issues/2336), [#1714](https://github.com/Fission-AI/OpenSpec/issues/1714) and [#1950](https://github.com/Fission-AI/OpenSpec/issues/1950).

## What Changes

- Let a project declare where its copy of a store lives: `store: { id, path, remote? }` and `references: [{ id, path, remote? }]`, with the path relative to the directory that holds `openspec/`. A declared path is the only place that project uses for the id. It never falls back to the registry.
- Resolve a store id named from inside a checkout of that store to that checkout.
- Stop with `store_checkout_missing` and a pasteable `fix` when a declared copy is absent, and teach the workflow skills to run that fix.
- Report how the store was found in the JSON root block, `openspec doctor` and `openspec store list`. Warn when a nested copy is not ignored by the enclosing repository.

## Capabilities

### New Capabilities

- `store-checkout-location`: how a store id resolves to a directory, and what is reported about it.

## Impact

Root selection, reference resolution, `doctor`, `store list`, the shared workflow guard text and the router's answers reference change. The registry and every existing config keep working unchanged. Older CLI versions reject the mapping form of `store:` rather than guess.
