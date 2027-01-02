## Why

When a change ADDs a requirement the main spec already has, the Sync skill overwrites the main spec's text. If a later change edited that requirement, syncing the earlier change again silently reverts the edit (#2289).

## What Changes

- Sync asks the user which version to keep when an ADDED requirement is already in the main spec and the two contradict. It keeps anything only the main spec has without asking. A name that differs only in case or spacing counts as the same requirement.
- Sync asks where `openspec archive` refuses, because the user may only be syncing their own revised change again.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `specs-sync-skill`: an ADDED requirement that already exists is no longer overwritten without asking.

## Impact

- `src/core/templates/workflows/sync-specs.ts` (skill and command text) and the generated `skills/openspec-sync-specs/SKILL.md`.
- Archive and Bulk archive run Sync inline, so they ask the same question.
