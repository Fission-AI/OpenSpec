# Review the spec before writing code

## Why

If we shorten a login link's lifetime from fifteen minutes to five, I want to read the five-minute rule next to the exceptions and correct it there. Today I have to review a separate copy and trust a later merge to put it back in the right place.

## What Changes

Propose edits the spec in this working copy and stops. A reviewer can change five minutes to eight in the same paragraph. Apply reads that paragraph again. Archive files the decision without touching the spec.

Use the same commands on main, on a branch, in a worktree, or in a folder without Git. A team that reviews pull requests can review the spec first and land it with the code. A solo developer can keep working where they are.

## Specs

- `opsx-propose-skill` — Draft the rule and its example where readers will find them.
- `change-creation` — Give new projects this workflow and let existing ones move together.
- `cli-show` — Use Git for a local comparison when available.
- `cli-validate` — Check the specs named in the proposal.
- `opsx-apply-skill` — Implement the latest wording.
- `opsx-update-skill` — Revise the same spec.
- `opsx-verify-skill` — Check the affected behavior against the implementation.
- `cli-archive` — Preserve history without replaying spec edits.

## Impact

Everyone sharing this folder sees the draft immediately. Deleting the proposal leaves the spec edit in place. Keep ideas for later in Explore or an issue. Separate competing drafts the same way you separate competing code changes.

This proposal uses the new workflow itself. The project's other changes keep their original instructions. See #2348 and #2340.
