# Lifecycle actions

> Run custom checks and other actions at key points in your OpenSpec workflow.

Lifecycle actions are instructions you give your agent to run at specific points in your OpenSpec workflow. Use them to check a plan before implementation, run a validation script when implementation finishes, or update an external issue after archiving.

## How it works

Define an action once, then choose when and how your agent runs it.

![Configuration model showing a Trigger with mode: auto connecting the change.apply.completed Hook (via on) to the run-tests Action (via action, with instruction Run pnpm test)](../diagrams/lifecycle-action-model.svg)

| Concept | Meaning |
| --- | --- |
| **Action** | What the agent should do. |
| **Hook** | A named checkpoint in the workflow. |
| **Trigger** | Connects an action to a hook. |
| **Mode** | Whether the agent runs the action automatically or asks first. |

## Run your first check

Set up a check through your agent, or configure it yourself.

### Ask your agent

```text
/openspec After implementing a change, run pnpm test and report any failures. Ask before making fixes.
```

Your agent proposes the action and its trigger, then asks before editing your configuration. Replace `pnpm test` with a command your project already uses.

### Configure it yourself

Add the following to `openspec/config.yaml` (or your [store's config](../multi-repo/stores.md)):

```yaml
lifecycle:
  actions:
    run-tests:
      title: Run project tests
      instructions: |
        Run pnpm test.
        Report any failures, or explain why the command could not run.
        Ask before making fixes.

  triggers:
    - on: change.apply.completed
      action: run-tests
      mode: auto
```

When implementation finishes through Apply, your agent is instructed to run the tests and report the results. You don't need to invoke the action separately.

If you already have a `lifecycle:` block, add the action and trigger to it rather than creating a second block. Run `openspec lifecycle actions` to inspect your configuration; it lists actions without executing them.

## What your agent receives

When your agent starts an OpenSpec operation, it reads the instructions for that operation. For Apply, that means a command such as:

```bash
openspec instructions apply --change add-rate-limit --json
```

OpenSpec resolves the configured actions and includes them in the response alongside the normal workflow instructions.

![Instruction delivery flow: when the agent starts Apply it runs openspec instructions apply, the OpenSpec CLI returns workflow and lifecycle instructions without running anything, and later in the same session the agent implements the change, reaches change.apply.completed, and runs pnpm test using its own tools](../diagrams/lifecycle-instruction-delivery.svg)

The lifecycle portion of the response for the example above looks like this:

```json
{
  "lifecycle": {
    "completed": [
      {
        "id": "run-tests",
        "mode": "auto",
        "title": "Run project tests",
        "instructions": "Run pnpm test.\nReport any failures, or explain why the command could not run.\nAsk before making fixes."
      }
    ],
    "handling": "...instructions for when and how to run the actions..."
  }
}
```

The response is shown in part, with the handling instructions abbreviated. Your agent uses those instructions to decide when to carry out each action and whether to run it automatically or ask first. It runs the action using its existing context, tools, permissions, and integrations; the CLI itself runs nothing.

Create and Archive follow the same delivery pattern through their own instruction commands. See the [CLI reference](../reference/cli.md#openspec-instructions) for the full contract.

## When actions run

OpenSpec has six built-in hooks: before and after creating, applying, and archiving a change. They fit into the workflows you already use; they do not add new phases.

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

| Mode | What happens | Use it for |
| --- | --- | --- |
| `auto` | Run without asking first. | Routine checks, such as running tests. |
| `suggest` | Offer the action and wait for your answer. | Work you may want to skip, such as updating an issue. |

With `suggest`, your agent might ask, "Run project tests before continuing?" If you accept, it runs the action. If you decline, it skips the action and continues. The title and optional description help you decide.

With `auto`, the agent can still ask questions when the action needs your input. Both modes respect the agent's normal tool permissions. Mode controls whether an action runs, not how its results are handled.

You can attach an action to several hooks or run several actions at the same hook. Actions at a hook run in trigger order.

## What's possible

Think about things you repeatedly ask your agent to do.

| Example | Hook |
| --- | --- |
| Find overlapping changes | `change.create.before` |
| Add a team review checklist | `change.create.completed` |
| Check a plan against a linked issue | `change.apply.before` |
| Exercise acceptance scenarios in a browser | `change.apply.completed` |
| Run an API compatibility script | `change.archive.before` |
| Update a linked issue or draft release notes | `change.archive.completed` |

For example, if your agent has a Linear integration:

```text
/openspec Before implementing a change, compare its plan with the requirements in the linked Linear issue. Report differences and ask me whether to update the plan.
```

Include the issue URL in the change's proposal so your agent can find it. These are examples you can adapt to your own tools and integrations, not checks built into OpenSpec.

## Choosing the right configuration

Use [project configuration](project-config.md) to decide what your agent knows, how it plans, how it works, and what it does at a checkpoint.

| Field | Use it to… | Example |
| --- | --- | --- |
| `context` | Share project knowledge | We use Playwright for browser tests. |
| `rules.proposal` | Shape proposals | Include success criteria and non-goals. |
| `rules.design` | Shape designs | Describe how the behavior will be tested. |
| `rules.tasks` | Shape task lists | Include testing tasks for new behavior. |
| `operations.apply.guidance` | Guide implementation | Write and run tests as you implement each task. |
| `lifecycle` | Run a distinct job at a checkpoint | After implementation, exercise the acceptance scenarios and report gaps. |

If you want to change how the agent writes an artifact or performs an operation, use rules or operation guidance. If you want a separate check or task to happen at a particular checkpoint, use a lifecycle action.

## Writing effective actions

- **Be specific:** Say what to check, which tools or evidence to use, and what to report.
- **Handle outcomes:** Explain what to do if a check fails, an input is missing, or a tool is unavailable. Say whether the agent should make changes or ask first.
- **Make actions safe to repeat:** Avoid duplicate writes or external updates.

For example, instead of "Check the implementation," use "Exercise the acceptance scenarios in the change's specs. Report observed behavior, discrepancies, and scenarios you couldn't verify."

If you already have a script, put the command in the action's `instructions` and tell the agent how to handle its output. There is no separate `command:` field. The agent runs the script using its available tools.

## Good to know

- **Execution:** Actions are instructions for your agent, not guaranteed background jobs. Direct CLI commands such as `openspec new change` and `openspec archive` do not run actions.
- **Enforcement:** A check can ask the agent to pause or report a failure, but OpenSpec does not enforce check results as policy gates. Use CI for checks that must run independently of the agent or block merging.
- **Repeated and interrupted runs:** Actions may run again when you resume Apply or revisit completed work. Resuming an existing change does not replay its Create actions, and failed creation skips `change.create.completed`.
- **Configuration:** Workflows use the action list from their initial instruction read. Config edits apply on the next operation. Run `openspec lifecycle actions` to diagnose invalid configuration; a returned lifecycle error stops the relevant edits.

After upgrading OpenSpec, run `openspec update` to refresh your skills.

See the [configuration reference](../reference/configuration/config-yaml.md#lifecycle) for exact syntax and validation rules, and the [CLI reference](../reference/cli.md#openspec-instructions) for operation-specific behavior.

Building your own workflow? Define a `custom.` hook and use [`openspec lifecycle actions --at <hook>`](../reference/cli.md#openspec-lifecycle-actions) to retrieve its actions from your own skill or orchestrator.
