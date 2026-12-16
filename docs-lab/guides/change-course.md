# Change course

> Revise, replace, or close a change in flight.

You can edit a change's planning files even after implementation starts. If the change is already archived, propose a follow-up.

## Keep the change or start a new one?

- **Keep the change** when the goal still holds. If you started limiting requests by IP and decide to limit them by API key, revise the rate-limiting change.
- **Start a new change** when the goal changes. If you decide to add usage alerts instead of rate limits, give the alerts their own proposal.

## Revise the plan

Edit a planning file directly for a small correction. When a decision affects several files, ask your agent to use [`openspec-update-change`](../reference/skills.md#openspec-update-change). Name the change and say what should be different.

In your AI chat:

```text
Update add-rate-limiting to limit requests per API key. Revise the spec and check which design decisions and tasks need to change.
```

Review the proposed edits together. The spec should describe the behavior you want, and the tasks should cover the work needed to get there.

## Resume implementation after a revision

Compare the revised plan with the code you already have. In `tasks.md`, leave completed work checked if it still fits. Rewrite and uncheck a task you need to redo, or add an unchecked task for new work.

For the rate-limiting change, you could keep the task that added the rate-limit response and add a task to change the counter from IP to API key.

Ask your agent to [apply the change again](../start/quickstart.md#step-4-apply). With every task checked, Apply reports that the tracked tasks are complete. Review the implementation against the revised spec before archiving.

## Close a change that won't ship

To keep a record of what you tried, ask your agent to record why you stopped and archive the change without syncing its delta specs. In your AI chat:

```text
We're dropping add-rate-limiting because the gateway already handles it. Record that in proposal.md, then use openspec-archive-change without syncing specs.
```

Confirm any warnings about unfinished work and choose **Archive without syncing** when offered. Check that the archive summary shows the new folder and that sync was skipped.

If code was already written or specs were already synced, review those edits with your agent and decide what to undo. The archived proposal records why you stopped. OpenSpec lists it with other archived changes, and `openspec validate --archived` still flags unchecked tasks.
