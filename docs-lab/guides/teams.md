# Teams

> Run OpenSpec as a team: what to commit, how a change rides its PR, and when to archive.

<!-- Draft: the parallel changes section is written. Retitled from "Teams & parallel changes" 2026-08-11: the page's job is running OpenSpec in a team; parallel changes stays as the touching-one-spec section, and the general parallel-changes answer (solo included) remains an unowned gap in message-map.md. Expanded in review: this page owns the git/PR conventions (the quickstart's archive step shows the mechanism; this page owns timing). Source for all three new sections: docs/team-workflow.md. "A change is a branch and a PR": one branch carries the change folder and the code, so the PR shows the plan and the diff together. "Review in pull requests": reviewer order proposal → spec delta → code; approach disagreements land on the proposal, not across 300 lines of diff. "When to archive": after the PR merges (recommended, specs/ only advances with shipped work) vs inside the PR (simpler, noisier diff); pick one and be consistent. Proposal-first PRs (plan reviewed before implementation starts) go under Advanced. -->

## Checking openspec/ into git

## A change is a branch and a PR

## Review in pull requests

## When to archive

## Parallel changes touching one spec

### Check for overlap before applying

Compare delta specs before you ask your agent to apply either change. Validation
checks each change against the current main spec. Two open changes can both
pass while editing the same requirement.

In your AI chat:

```text
Compare the delta specs for add-session-timeout and add-remember-me. Show me any
requirement both changes edit and tell me if one change needs to land first.
```

If a change is on another branch, give the agent its PR or branch so it can read
both deltas. If both edits can coexist, agree which change lands first. If they
disagree about what the system should do, settle the expected behavior with the
other author before implementing.

### Update the second delta before archiving

Once the first change's spec update is in your checkout, ask your agent to
bring the second delta up to date before archiving. Use the same approach if
validation reports that a `MODIFIED` requirement omits scenarios.

In your AI chat:

```text
Update the add-remember-me delta against the latest main spec. Keep the first
change's behavior and scenarios, then add the remember-me behavior. Show me
the diff and validate the change again before archiving.
```

## Advanced: conventions for larger teams
