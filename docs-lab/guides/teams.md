# Teams

> Run OpenSpec as a team: what to commit, how a change rides its PR, and when to archive.

<!-- Partial draft: the other sections are headings only. Retitled from "Teams & parallel changes" 2026-08-11: the page's job is running OpenSpec in a team; parallel changes stays as the touching-one-spec section, and the general parallel-changes answer (solo included) remains an unowned gap in message-map.md. Expanded in review: this page owns the git/PR conventions (the quickstart's archive step shows the mechanism; this page owns timing). Source for all three new sections: docs/team-workflow.md. "A change is a branch and a PR": one branch carries the change folder and the code, so the PR shows the plan and the diff together. "Review in pull requests": reviewer order proposal → spec delta → code; approach disagreements land on the proposal, not across 300 lines of diff. "When to archive": after the PR merges (recommended, specs/ only advances with shipped work) vs inside the PR (simpler, noisier diff); pick one and be consistent. Proposal-first PRs (plan reviewed before implementation starts) go under Advanced. -->

## Checking openspec/ into git

## A change is a branch and a PR

If your `openspec/` folder lives in the code repo, open the branch or worktree
where you want to build the change before you ask your agent to propose it.
Propose writes the change folder in the checkout the agent opens. OpenSpec
leaves branch creation to you.

Use that checkout for Apply, too. Commit the change folder with the code so
reviewers can read the plan and implementation in the same PR.

### Find a change in another worktree

If a change is missing or its progress looks stale, open the agent in the
worktree where you worked on it. In your AI chat:

```text
Find the add-rate-limiting change in this checkout. Show me the folder path and how many tasks are complete.
```

For repo-local changes, OpenSpec reads the change folder and task checkboxes
from the current checkout. Use the path and task count the agent reports to
confirm it found the right copy before you ask it to continue.

## Review in pull requests

## When to archive

## Parallel changes touching one spec

## Advanced: conventions for larger teams
