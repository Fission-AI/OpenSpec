# One spec per working copy

The spec describes intended behavior for the version of the project beside it. Each team decides how to accept it. A branch name, a completed checklist and an archive date cannot tell us what a team approved or deployed.

## Keep one copy

The proposal lists capability IDs under `## Specs`. These are the same IDs as `openspec list --specs`. They stay useful after the proposal moves into the archive. A change without a behavioral effect writes `None.` there.

Resolve IDs only inside the selected root's specs directory. Keep generated artifacts inside the change directory. Supply the resolved specs separately as inputs to Apply. File checks can establish that the specs exist and parse. The author must still show the actual wording, and Verify must compare it with code and tests.

## Use Git only for comparison

A local diff compares listed files with the current commit. It can include someone else's edits to those files. Never present it as proof of authorship. A committed change belongs in the team's usual review. Without a baseline, show what the author just edited or point to the current text. Keep no second copy or branch mapping.

## Upgrade at the project boundary

Use the existing schema reference to record the revision. Keep the previous revision available for old projects and changes. The generated `skip_specs` marker protects earlier clients that would otherwise replay unexpected delta files. It skips only change-local deltas here. Preserve project rules for editing the actual specs.

Do not convert old deltas. Resolve overlapping edits before applying either change. A team with automation that replays deltas can stay on its current revision.
