# Lifecycle actions

> Run custom checks at key points in your OpenSpec workflow.

Check for overlapping changes before creating a proposal, check that requirements are ready before implementing, or verify that the implementation matches your specs when the work is done.

Define these checks once in your project's configuration. Your agent runs them automatically or asks whether to run them when it reaches the relevant point in the workflow. Checks can inspect code, compare requirements, run scripts, and use the tools available to your agent.

Lifecycle actions also support other jobs, such as drafting release notes or updating a linked issue.

New to the workflow? Start with the [Quickstart](../start/quickstart.md).

## Run your first check

Using a version of OpenSpec older than 2.3.0? [Upgrade the CLI](../start/installation.md#updating), run `openspec update` to refresh your skills, and restart your agent if needed. You only need to do this once; editing lifecycle configuration doesn't require another skill update.

**1. Ask your agent to set up the check.**

In your AI chat:

```text
/openspec Set up a check that verifies the implementation against my specs whenever a change finishes implementing.
```

The agent proposes the configuration and asks before it edits your config. In Codex, invoke the skill as `$openspec` ([other tools](../start/quickstart.md#not-sure-what-to-ask-start-with-openspec)).

To configure it yourself, add the following to `openspec/config.yaml`. If you use a [store](../multi-repo/stores.md), use the store's config instead. Your agent writes the same kind of block, though its instructions may be worded differently.

```yaml
lifecycle:
  actions:
    verify-implementation:
      title: Check implementation against specs
      instructions: |
        Check whether the implementation satisfies the behaviors
        described in this change's specs.
        Inspect the code and relevant tests. Run focused tests
        where useful.
        Report missing behavior, untested scenarios, and any
        uncertainty, with supporting evidence.
        Do not modify any files.

  triggers:
    - on: change.apply.completed
      action: verify-implementation
      mode: auto
```

Whenever your agent finishes implementing a change through Apply, it checks the implemented behavior against the specs. You don't have to ask it to verify its work separately. An action defines what the agent should do; a trigger defines when and how it runs.

**2. Check your configuration.**

In your terminal:

```bash
openspec lifecycle actions
```

This lists the configured actions; it doesn't execute them. For a store, add `--store <id>`.

**3. Apply a change.**

Apply a change as usual. When implementation finishes, your agent runs the check and reports what it finds. For example:

```text
Implementation complete (8/8 tasks).

Checking implementation against specs...

- The API returns 429 when the rate limit is exceeded.
- The rate-limit recovery scenario has no corresponding test.
- I couldn't verify behavior under concurrent requests.

Would you like me to address these gaps before archiving?
```

This is an example of an agent response, not a fixed OpenSpec report format. You can address the findings, revisit the plan, or continue.

## When checks run

Checks run at specific points in the workflows you already use. They don't introduce a new phase or require you to follow a fixed sequence. For example, you can apply part of a change, revisit the plan, and resume implementation; the before-apply check can run again when you resume.

Built-in workflows use the same hooks whenever they create, implement, or archive a change.

| Hook | When it runs |
| --- | --- |
| `change.create.before` | Before creating a change. |
| `change.create.completed` | After the change is created, before writing any planning artifacts. |
| `change.apply.before` | Before starting or resuming implementation when work is ready. |
| `change.apply.completed` | When tracked tasks are complete, or implementation finishes without task tracking. |
| `change.archive.before` | Before syncing specs or moving the change to the archive, after the user has confirmed archiving where required. |
| `change.archive.completed` | After the change moves to the archive, even if specs were not synced. |

- **Create**: New, Propose, Fast-forward, confirmed Explore capture, and Onboard all use both creation hooks. Continuing an existing change skips both. A failed create skips `change.create.completed`. Creating a change is not the same as completing its plan. To check the plan before implementation, use `change.apply.before`.
- **Apply**: Blocked implementation skips both hooks. Paused implementation skips `change.apply.completed`. Applying an already-completed change runs only `change.apply.completed` again. Onboard uses the standard Apply workflow.
- **Archive**: Cancelling or finding an existing archive target during preflight skips both hooks. Bulk Archive runs the hooks once for each change it archives. Onboard uses the standard Archive workflow.

You can run several checks at the same hook, or reuse an action at different hooks. Actions at a hook run in trigger order.

## Modes

Choose whether the agent runs a check automatically or asks you first.

| Mode | What happens |
| --- | --- |
| `auto` | The agent runs the action without asking first. Use it for checks you want on every applicable run. |
| `suggest` | The agent asks whether to run the action and waits for your answer. Accept to run it, or skip to continue the workflow. |

Both modes respect your agent's normal tool permissions. Automatic doesn't mean permission-free.

Checks don't have to return pass or fail. Use the action's instructions to tell the agent what to investigate, what evidence to report, and when to ask you for a decision. For example, it can surface a conflict in the requirements and ask whether you want to revise the plan before continuing.

## Combine actions

Keep all actions and triggers under one `lifecycle:` block. A repeated top-level `lifecycle:` key fails validation.

The following configuration keeps the first check and adds a requirements check that asks before Apply starts. If you followed the first example, replace its `lifecycle:` block with this one. If you already have other actions, keep them and add only the new action and trigger.

```yaml
lifecycle:
  actions:
    verify-implementation:
      title: Check implementation against specs
      instructions: |
        Check whether the implementation satisfies the behaviors
        described in this change's specs.
        Inspect the code and relevant tests. Run focused tests
        where useful.
        Report missing behavior, untested scenarios, and any
        uncertainty, with supporting evidence.
        Do not modify any files.
    check-requirements:
      title: Check requirements before implementation
      description: Flag conflicts, ambiguity, and missing scenarios before editing code.
      instructions: |
        Read the change's planning artifacts.
        Identify conflicting requirements, ambiguous behavior, missing
        acceptance scenarios, and unresolved decisions.
        Ask for clarification on material gaps; otherwise continue.

  triggers:
    - on: change.apply.completed
      action: verify-implementation
      mode: auto
    - on: change.apply.before
      action: check-requirements
      mode: suggest
```

## What's possible

Think about the things you repeatedly ask your agent to do, or the things you wish it would remember to do on its own. You can turn those into lifecycle actions.

Here are a few ideas to get you started. Adapt the instructions, choose when they run, and use the tools and integrations available to your agent. Make them your own.

| Example | Possible hook | Example instructions |
| --- | --- | --- |
| Find overlapping changes | `change.create.before` | Search existing specs and active changes for behavior that overlaps with the requested work. If there is overlap, point it out and ask whether to extend an existing change instead. |
| Identify affected services | `change.apply.before` | Trace the affected APIs and dependencies to identify services, packages, and consumers that may need corresponding changes or tests. Report the affected components and why they matter. |
| Exercise acceptance scenarios | `change.apply.completed` | Use the available browser, API client, or test tools to exercise the scenarios in the change's specs. Report observed behavior, any discrepancies, and scenarios you could not verify. |
| Collect verification evidence | `change.apply.completed` | Run the relevant tests and collect evidence for the specified behaviors, such as test results, screenshots, or API responses. Map each piece of evidence to the scenario it demonstrates. Distinguish verified behavior from untested behavior. |
| Check deployment readiness | `change.archive.before` | Identify migrations, new environment variables, feature flags, and rollout dependencies introduced by this change. Check that the required deployment steps are documented, and flag anything that still needs attention. |

**Run existing checks.** An action's instructions can say, "Run `scripts/check-api-compatibility.sh` and explain any failures. If the script can't run, tell me why." Attach it to a hook that makes sense for your project. OpenSpec doesn't execute the script directly; your agent runs it using its available tools.

These are illustrative instructions, not built-in checks. OpenSpec doesn't supply a browser, test runner, or other tool, and an action can only use what your agent has.

### Beyond checks

Actions aren't limited to checks. Use them to carry out recurring work around a change, such as updating documentation, recording implementation decisions, preparing release notes, or keeping a linked issue up to date. Your agent can use the same tools and integrations it has available elsewhere in the workflow.

| Example | Possible hook | Example instructions |
| --- | --- | --- |
| Initialize supporting files | `change.create.completed` | Add the team's review checklist to the newly created change without writing the planning artifacts. |
| Capture implementation decisions | `change.apply.completed` | Identify significant implementation decisions that weren't captured in the plan. Propose updates to the relevant planning artifacts, explaining why each decision matters. Ask before changing the plan. |
| Draft release notes | `change.archive.completed` | Read the archived change's proposal and specs. Draft release notes describing the user-visible changes, including breaking changes and migration steps where applicable. Omit internal implementation details unless relevant to users. |

You can ask your agent to set up any of these. In your AI chat:

```text
/openspec Set up an action that adds our review checklist whenever I create a change.
```

### Update a Linear issue after archiving

If your coding agent has access to Linear through an MCP server, you can use an action to keep a linked issue up to date when you archive a change. For example, include the Linear issue URL in the change's proposal so your agent can find it later.

If you already have a `lifecycle:` block, add the action and trigger below to it.

```yaml
lifecycle:
  actions:
    update-linear-issue:
      title: Update linked Linear issue
      instructions: |
        Find the Linear issue linked from this archived change.
        If no issue is linked, skip the action.
        If Linear is unavailable, report that and stop this action.
        Prepare a summary of the implementation, verification
        evidence, and remaining follow-up work.
        Show the proposed update and ask for confirmation
        before writing it to the issue.
        Avoid posting a duplicate update if one already exists.

  triggers:
    - on: change.archive.completed
      action: update-linear-issue
      mode: suggest
```

This requires your agent to have the Linear integration configured and permission to update the issue. OpenSpec doesn't connect to Linear itself. Archiving a change doesn't necessarily mean every task is complete or every spec was synced, so the summary should reflect what actually happened.

Linear is just an example. Adapt the same pattern to your own systems and workflows.

## Look up a hook from your own skills

In your own skills or orchestrators, use `openspec lifecycle actions --at <hook> --json` to retrieve the actions for a built-in or custom hook. Run them in the returned order, respecting each action's mode. Pass `--store <id>` for store-backed work.

The command only returns configuration; your skill or orchestrator is responsible for executing the actions. See the [CLI reference](../reference/cli.md#openspec-lifecycle-actions) for the response format.

A hook name starting with `custom.`, such as `custom.security-review.completed`, is yours to read from your own skills. Any other name must be a built-in hook, so a typo like `change.aply.before` fails validation.

## Behavior and limitations

- **Execution:** Your agent runs configured actions. Direct CLI commands such as `openspec new change` and `openspec archive` do not run them.
- **When checks find a problem:** The agent follows your action's instructions, which can ask it to report findings or pause for input. Check results are not enforced by OpenSpec.
- **Invalid configuration:** Built-in workflows stop before the relevant edits when they receive a lifecycle configuration error. Run `openspec lifecycle actions` to diagnose it.
- **Archive without instructions:** If Archive or Bulk Archive can't read its instructions from the CLI at all, it continues without actions. A lifecycle configuration error still stops it.
- **Interrupted creation:** Resuming an existing change does not replay Create actions. If a session ends before an action finishes, ask the agent to check what already happened before retrying it.
- **Repeated runs:** OpenSpec does not track which actions ran. Apply actions can run again when you resume or revisit completed implementation. Make actions safe to repeat.
- **Configuration changes:** Built-in workflows read the configured actions once at the start of an operation and use that list for the rest of the run. Edits to `config.yaml` take effect on the next operation, not mid-run.

Use [operation guidance](project-config.md#operations) to tell the agent to write tests as it implements each task. Use a lifecycle action to check that specified scenarios are covered once implementation is complete. Every `lifecycle` field and validation rule is in the [config.yaml reference](../reference/configuration/config-yaml.md#lifecycle).
