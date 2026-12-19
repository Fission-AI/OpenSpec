# Teams

> Run OpenSpec as a team: what to commit, how a change rides its PR, and when to archive.

## What a spec means

Read a spec as the intended behavior for the code in that working copy. While you're working, the spec can be ahead of the implementation. To check a release, read its version of the spec and verify the behavior against that release.

With [direct spec editing](../start/quickstart.md#step-2-propose), OpenSpec leaves approval to your usual review process. An archive date tells you when someone filed the plan.

## Checking openspec/ into git

Keep the edited specs, the change folder and the implementation together. Share `openspec/config.yaml` so the team uses the same workflow for new proposals.

Use the same prompts on main, on a branch or in a worktree. OpenSpec uses the files you already have open in that project. Uncommitted edits can follow you when you switch branches.

## Review in pull requests

1. **Review the wording first.** Open a draft pull request with the proposal and the edited specs. Read the reason in `proposal.md`, then follow the list under `## Specs`. Check the examples against real cases.
2. **Correct the spec in place.** A reviewer can suggest a change on the exact line. Apply reads the latest version in your working copy.
3. **Review the implementation in the same pull request.** Match the tests to the examples. Merge the spec and implementation together.

If you work directly on main, review the local edits before you ask for implementation. Commit when the spec and code agree.

## When to archive

Archive after the work passes review. You can include the folder move in the pull request or file the plan after merge. For direct edits, both leave the spec unchanged.

## Parallel changes touching one spec

Everyone using the same folder sees the same wording. Use separate working copies for competing versions. Check the examples again when you bring the changes together, even if Git can merge the text.

**Shared stores** have their own working copy. Two code worktrees that point at the same [store](../multi-repo/stores.md) still share its specs.

**Older proposals** may have a pending delta for a spec you want to edit. Finish or reconcile that proposal first. The CLI stops an overlapping delta from overwriting a direct proposal in the same project.

## Deferred or abandoned work

Keep ideas for later in Explore or an issue. If you've already proposed the change, save the decision and undo the specific spec edits before you drop the proposal. Preserve anyone else's edits in the same files.
