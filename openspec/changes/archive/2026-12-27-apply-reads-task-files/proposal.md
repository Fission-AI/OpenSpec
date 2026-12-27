# Proposal

## Why

`openspec instructions apply --json` returns every task as a parsed list, and the agent also reads the same tasks in the task files. The Apply skill then makes the agent tick tasks by the list's line numbers and, on `main`, ask for the whole reply again after every task. On a real 24-task change that added about 80,000 tokens to one run (#2304), for information the agent already had (#2303).

## What Changes

- The apply instructions reply gains `trackingFiles`: the paths of the files that hold the change's tasks.
- The Apply skill ticks each task in its task file as soon as the task is done. It no longer uses the `sourcePath` and `line` of the parsed list.
- The Apply skill asks the CLI for progress once more, when the work finishes or pauses, and reports completion from that reply. Rereading after every task is gone, and any other refresh is the agent's call.
- The Verify skill reads task descriptions and their state from the task files, and the counts from `progress`. It no longer depends on the parsed list.
- The parsed `tasks` list stays in the reply, unchanged, for the rest of this major version. The docs and release notes say it is deprecated and name `trackingFiles` as its replacement. Removing it is a later change, in the next major version.

Nothing here is breaking. Older installed skills and outside scripts that read `tasks` keep working.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-artifact-workflow`: the apply instructions reply names the task files, and keeps the deprecated `tasks` list until the next major version.
- `opsx-apply-skill`: the skill ticks tasks in the task files and rereads progress once before reporting completion.
- `opsx-verify-skill`: Completeness Verification takes task evidence from the task files and `progress`, not from the parsed list.

## Impact

- **CLI:** `openspec instructions apply --json` gains one field. The reply is slightly larger until `tasks` is removed.
- **Skills:** `openspec-apply-change` and `openspec-verify-change` change. Users run `openspec update` to get them.
- **Docs:** `docs/agent-contract.md` section 4.6.
- **Pull request:** this work goes inside #2485, which then closes #2304 and #2303. Its title, description and evaluation are redone on the final text.
- **Not affected:** the human-readable output of `openspec instructions apply`, the progress counts, the `state` values, lifecycle actions, and the text of the retired `/opsx:*` command files.
