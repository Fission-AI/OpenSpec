## Why

When a workflow skill isn't installed, the `/openspec` router reads `references/without-skills.md` and does the step with CLI commands instead. Onboarding also archives with `openspec archive --yes` rather than the archive workflow. These second implementations behave differently from the skills they replace. CLI archiving uses the stricter deterministic merge (#2322), `--yes` skips the confirmations the archive skill asks, and the "sync" fallback suggests archiving, which ends the change the user asked to keep open. Each one is also a second copy of a workflow that has to be kept in step by hand. (#2325)

## What Changes

- The router no longer carries CLI steps for missing skills. When a request needs a skill that isn't installed, the router says which skill and how to add it, and doesn't do that work another way.
- A request with several steps runs in order and stops at the first step whose skill is missing, the same way it already stops when a skill waits for the user. Steps before it still happen, and a later step never runs without the one before it.
- Onboarding archives its change through the archive workflow, the same path the user will use afterwards. When the change isn't archived (the workflow isn't installed, it stops, or the user wants to wait), onboarding says what's left and the recap doesn't claim an archive that didn't happen.
- The quickstart's multi-step example uses skills the default profile installs.
- `openspec update` removes the retired `references/without-skills.md` from existing project and global installs.
- CLI commands, profiles, and every other skill are unchanged.

## Capabilities

### New Capabilities

- `openspec-router-skill`: how the `/openspec` router handles a request whose skill isn't installed.

### Modified Capabilities

- `opsx-onboard-skill`: the archive phase hands off to the archive workflow, and the recap reflects whether the change was archived.

## Impact

- `src/core/templates/workflows/router.ts`, `src/core/templates/workflows/onboard.ts`, and the generated `skills/openspec/` and `skills/openspec-onboard/`.
- Router install tests, template parity hashes, and the docs that described the CLI fallback (`docs-lab/start/quickstart.md`, `docs-lab/reference/skills.md`).
