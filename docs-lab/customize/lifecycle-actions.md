# Lifecycle actions

> Run custom checks and other actions at key points in your OpenSpec workflow.

Lifecycle actions let you define work your agent should do at specific points in your workflow. Run validation scripts after implementation, check for breaking changes before archiving, or keep external systems up to date as you work.

## Run your first check

Ask your agent to set up a check:

```text
/openspec Before implementing a change, check its plan against the linked Linear issue. Report any differences and ask me if the plan needs to change.
```

Your agent proposes the configuration and asks before editing it. This check requires a Linear integration in your agent and an issue URL in the change's proposal. You can also use a check that runs a script your project already provides.

To configure the check yourself, add it to `openspec/config.yaml` (or your [store's config](../multi-repo/stores.md)):

```yaml
lifecycle:
  actions:
    check-linear-requirements:
      title: Check plan against Linear
      instructions: |
        Find the Linear issue linked in the change's proposal.
        If no issue is linked, skip the check.
        If Linear is unavailable, report that and skip the check.
        Compare the current issue requirements with the planned behavior.
        Report any discrepancies and ask whether the plan needs updating.
        Do not edit the plan or the issue.

  triggers:
    - on: change.apply.before
      action: check-linear-requirements
      mode: auto
```

When you start implementing a change, your agent runs the check before editing the code. If the requirements differ from the plan, you can decide whether to update the plan before continuing.

Run `openspec lifecycle actions` to see your configured actions. This command lists actions without running them.

## Actions and triggers

- **Action:** Instructions for a piece of work, such as running a script or checking a plan against a Linear issue.
- **Hook:** A named point in the workflow where actions can run.
- **Trigger:** Connects an action to a hook and specifies its mode.
- **Mode:** Whether the agent runs the action automatically or asks you first.

At the start of an operation, OpenSpec includes the matching actions alongside the workflow instructions. Your agent carries them out at the configured hooks using its existing context and tools.

### When actions run

These hooks are available in the built-in workflows that create, implement, and archive changes. They don't introduce new phases or require a fixed sequence.

| Hook | When it runs |
| --- | --- |
| `change.create.before` | Before creating a change. |
| `change.create.completed` | After the change is created, before writing any planning artifacts. |
| `change.apply.before` | Before starting or resuming implementation when work is ready. |
| `change.apply.completed` | When tracked tasks are complete, or implementation finishes without task tracking. |
| `change.archive.before` | Before syncing specs or moving the change to the archive, after the user has confirmed archiving where required. |
| `change.archive.completed` | After the change moves to the archive, even if specs were not synced. |

Creating a change is not the same as completing its plan. To check the plan before implementation, use `change.apply.before`.

### Modes

| Mode | Use it when |
| --- | --- |
| `auto` | You want the agent to run the action without asking first, such as running a compatibility check. |
| `suggest` | You want to decide whether to run it, such as updating a linked issue. The agent offers the action and waits for your answer before continuing. |

Give your action a clear title and, if useful, a short description so you know what you're accepting.

Both modes respect your agent's normal tool permissions. An automatic action can still ask you for input. Mode determines whether to run an action, not how to handle its result.

You can define multiple actions, attach an action to multiple hooks, or run several actions at the same hook. Actions at a hook run in trigger order.

Keep all actions and triggers under a single `lifecycle:` block. When adding another action, merge its definition into `actions` and append its trigger to `triggers`.

## What's possible

Think about the things you repeatedly ask your agent to do. You can turn those into lifecycle actions.

| Example | Hook |
| --- | --- |
| Find overlapping changes | `change.create.before` |
| Add the team's review checklist | `change.create.completed` |
| Check the plan against a linked issue | `change.apply.before` |
| Exercise acceptance scenarios in a browser | `change.apply.completed` |
| Run the team's API compatibility script | `change.archive.before` |
| Update a linked Linear or Jira issue | `change.archive.completed` |
| Draft release notes | `change.archive.completed` |

These are examples of actions you can define, not built-in checks. Adapt them to the tools and integrations available to your agent.

## Choosing the right configuration

Use [project configuration](project-config.md) to shape how your agent works. Use lifecycle actions for distinct jobs you want it to perform at a checkpoint.

| Field | Use it for | Example |
| --- | --- | --- |
| `context` | Project knowledge and conventions | We use Django and PostgreSQL. |
| `rules.proposal` | How proposals are written | Include success criteria and non-goals. |
| `rules.design` | How designs are written | Explain architectural trade-offs. |
| `rules.tasks` | How tasks are written | Include testing tasks for new behavior. |
| `operations.apply.guidance` | How implementation is carried out | Write and run tests as you implement each task. |
| `lifecycle` | Work at a specific checkpoint | After implementation, exercise the acceptance scenarios and report gaps. |

For example, if you want better testing, use task rules to plan the testing work, operation guidance to tell the agent how to test as it implements, and a lifecycle action for a separate check once implementation finishes.

## Writing effective actions

- Be specific about what to check or accomplish, and which tools or evidence to use.
- Tell the agent what to do with findings or missing inputs, including whether to report them, make changes, or ask for a decision.
- Make actions safe to run again, especially when they modify files or external systems.

Instead of "Check the implementation", try "Exercise the acceptance scenarios in the change's specs. Report observed behavior, discrepancies, and scenarios you couldn't verify."

### Run existing scripts

If your project already has a check, tell your agent which command to run and what to do with the result. For example, use these action instructions:

> Run `pnpm test`. Report any failures. If the command can't run, tell me why. Ask me before making fixes.

Your agent runs the command using its available tools. You don't need a separate script action or command field.

## Good to know

- Your agent runs actions. Direct CLI commands do not run them.
- Use CI for checks that must run independently of the agent or block merging. OpenSpec does not enforce action results as policy gates.
- Actions can run more than once. Resuming an existing change does not replay its Create actions.
- If your configuration is invalid, run `openspec lifecycle actions` to diagnose it. Built-in workflows stop before the relevant edits when they receive a lifecycle configuration error.

After upgrading OpenSpec, run `openspec update` to refresh your skills.

See the [configuration reference](../reference/configuration/config-yaml.md#lifecycle) for exact syntax and validation rules.

Building your own workflow? Define a `custom.` hook and use the [CLI reference](../reference/cli.md#openspec-lifecycle-actions) to retrieve its actions from your own skill or orchestrator.
