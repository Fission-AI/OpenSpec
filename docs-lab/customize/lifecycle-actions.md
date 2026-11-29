# Lifecycle actions

> Run custom checks at key points in your OpenSpec workflow.

Check for overlapping changes before creating a proposal, check that requirements are ready before implementing, or verify that the implementation matches your specs when the work is done.

Define these checks once in your project's configuration. Your agent runs them automatically or asks whether to run them when it reaches the relevant point in the workflow. Checks can inspect code, compare requirements, run scripts, and use the tools available to your agent.

Lifecycle actions also support other jobs, such as drafting release notes or preparing feedback.

New to the workflow? Start with the [Quickstart](../start/quickstart.md).

## Run your first check

**1. Add the action and trigger to `openspec/config.yaml`.**

For a project backed by a [store](#lifecycle-actions-in-a-store), put `lifecycle:` in the store's `openspec/config.yaml` instead of the repo's.

```yaml
# openspec/config.yaml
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

Whenever your agent finishes implementing a change through Apply, it checks the implemented behavior against the specs. You don't have to ask it to verify its work separately. An action defines what the agent should do; a trigger attaches it to a [hook](#when-checks-run) with a [mode](#modes).

**2. Check your configuration.**

```bash
# In your terminal
openspec lifecycle actions
```

```text
Lifecycle actions (/Users/you/projects/my-app)

change.apply.completed
  1. verify-implementation (auto): Check implementation against specs

Show one hook with its instructions: openspec lifecycle actions --at <hook>
```

This command inspects and validates your configuration without running any checks. Pass `--store <id>` for a store-backed project. A mistake in `lifecycle:` makes this command exit 1 and name each problem. `openspec validate --all` reports the same problems on a `config/lifecycle` line.

**3. Refresh your installed skills.**

```bash
# In your terminal
openspec update
```

Make sure your CLI supports lifecycle actions, then run `openspec update` to refresh your installed skills. If your tool runs in an IDE, restart it so it picks up the refreshed skills. Once you have lifecycle-aware skills, editing `config.yaml` doesn't require another update.

**4. Apply a change.**

Apply a change as you normally would. Once implementation is complete, your agent runs the check and reports what it finds. For example:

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

Checks run at specific points in the workflows you already use. They don't introduce a new phase or require you to follow a fixed sequence. For example, you can apply part of a change, revisit the plan, and resume implementation; a before-apply check can run again when you resume.

OpenSpec's built-in skills read five built-in hooks. These hooks run only in the listed skills, not in other workflows (such as fast-forward) or on globally observed state transitions:

| Hook | When it runs | Skills |
| --- | --- | --- |
| `change.create.before` | Before creating a new change | [`openspec-propose`](../reference/skills.md#openspec-propose), [`openspec-new-change`](../reference/skills.md#openspec-new-change) |
| `change.apply.before` | Before implementation starts or resumes, when there is work ready to implement (not when Apply is blocked or already complete) | [`openspec-apply-change`](../reference/skills.md#openspec-apply-change) |
| `change.apply.completed` | When tracked tasks are complete, including when Apply is invoked on an already-completed change; for schemas without tracking, when implementation finishes without pausing | [`openspec-apply-change`](../reference/skills.md#openspec-apply-change) |
| `change.archive.before` | Once per change, before syncing specs or moving the change to the archive | [`openspec-archive-change`](../reference/skills.md#openspec-archive-change), [`openspec-bulk-archive-change`](../reference/skills.md#openspec-bulk-archive-change) |
| `change.archive.completed` | Once per change, after its folder moves to the archive, whether or not specs were synced | [`openspec-archive-change`](../reference/skills.md#openspec-archive-change), [`openspec-bulk-archive-change`](../reference/skills.md#openspec-bulk-archive-change) |

You can run several checks at the same hook, or reuse an action at different hooks. Actions at a hook run in trigger order. Write checks that are safe to run again.

A hook name starting with `custom.`, such as `custom.security-review.completed`, is yours to read from your own skills. Any other name must be a built-in hook, so a typo like `change.aply.before` fails validation.

## Modes

Choose whether the agent runs a check automatically or asks you first.

| Mode | What happens |
| --- | --- |
| `auto` | The agent runs the action without asking first. Use it for checks you want on every applicable run. |
| `suggest` | The agent asks whether to run the action and waits for your answer. Accept to run it, or skip to continue the workflow. |

Both modes respect your agent's normal tool permissions. Automatic doesn't mean permission-free.

Checks don't have to return pass or fail. Use the action's instructions to tell the agent what to investigate, what evidence to report, and when to ask you for a decision. For example, it can surface a conflict in the requirements and ask whether you want to revise the plan before continuing.

Lifecycle actions are not enforced policy gates. An action can ask the agent to pause, but OpenSpec doesn't automatically block an operation based on a check's result. Invalid lifecycle configuration is different: built-in skills stop before making edits when config validation fails. See [Validation](../reference/configuration/config-yaml.md#validation) for the full configuration contract.

## Common checks

Use these patterns as starting points and adapt the instructions to your project:

| Check | Hook | Instructions to use |
| --- | --- | --- |
| Check for overlapping changes | `change.create.before` | Search active changes and existing specs for overlapping behavior. Report potential duplication and whether an existing change could be extended. Do not create or edit files. |
| Check requirements before implementation | `change.apply.before` | Read the change's planning artifacts. Identify conflicting requirements, ambiguous behavior, missing acceptance scenarios, and unresolved decisions. Ask for clarification on material gaps; otherwise continue. |
| Check implementation against specs | `change.apply.completed` | Use the [first example](#run-your-first-check) above. |
| Check compatibility before archive | `change.archive.before` | Inspect changes to public APIs, schemas, and configuration. Identify unintended breaking changes and missing migration notes. Report findings with evidence. Do not modify files. |

### Combine multiple checks

If you already have a `lifecycle:` block, add the new entries to its `actions` map and append the triggers to its `triggers` list. Don't create a second `lifecycle:` block; duplicate top-level `lifecycle:` keys fail validation.

This configuration keeps the automatic post-Apply check and adds a `suggest` requirements check before Apply:

```yaml
lifecycle:
  actions:
    check-requirements:
      title: Check requirements before implementation
      description: Flag conflicts, ambiguity, and missing scenarios before editing code.
      instructions: |
        Read the change's planning artifacts.
        Identify conflicting requirements, ambiguous behavior, missing
        acceptance scenarios, and unresolved decisions.
        Ask for clarification on material gaps; otherwise continue.
        Do not modify any files.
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
    - on: change.apply.before
      action: check-requirements
      mode: suggest
    - on: change.apply.completed
      action: verify-implementation
      mode: auto
```

### Run existing checks and scripts

You can use lifecycle actions with checks your team already has, such as a compatibility script, a test command, or an internal validation tool. Tell the agent which command to run, what to do with its output, and when to surface a problem.

```yaml
lifecycle:
  actions:
    check-compatibility:
      instructions: |
        Run scripts/check-api-compatibility.sh.
        Report any breaking changes and the relevant output.
        If the command cannot run, report why.
        Do not modify files.

  triggers:
    - on: change.archive.before
      action: check-compatibility
      mode: auto
```

Replace the script path with a command your project provides. Your agent runs the command using its normal tool permissions; OpenSpec does not execute it directly. The script determines what gets checked, and a failed script does not automatically block archiving.

Actions don't call one another. To run a script and then ask to run another check at the same hook, add both triggers to the same `lifecycle:` block in the order you want them to run.

### Check linked requirements before implementation

When a change's planning artifacts link to external requirements (such as a spec in another repository), you can ask your agent to reread those sources before editing code:

```yaml
lifecycle:
  actions:
    requirements-review:
      title: Check linked requirements against the plan
      description: Reread linked requirements and compare them with this change.
      instructions: |
        Read the sources linked from this change's planning artifacts.
        Compare what they say now with the accepted plan.
        Report conflicts, the work they affect, and anything you could not read.
        Do not edit the plan or the sources.

  triggers:
    - on: change.apply.before
      action: requirements-review
      mode: suggest
```

What this check can and can't tell you:

- **It compares the source as it is now with the plan as it is now.** It can tell you they conflict. It can't tell you what changed since you planned, because nothing recorded the earlier version.
- **A conflict doesn't mean the implementation is wrong.** The source may be a proposal, not an agreed requirement.
- **An unreadable source is reported as unread.** It is never reported as checked.

The instructions tell your agent not to edit the plan or the sources. To act on a finding, keep the plan as it is, or ask your agent to update the change ([`openspec-update-change`](../reference/skills.md#openspec-update-change)), which confirms before it edits.

## Other uses for actions

Lifecycle actions aren't limited to checks. You can also use them to draft release notes, changelog entries, or feedback once implementation finishes.

### Draft upstream feedback after Apply

This action asks whether to draft feedback for the team that owns the requirements after Apply completes:

```yaml
lifecycle:
  actions:
    upstream-feedback:
      title: Draft upstream feedback
      description: Find decisions or evidence worth sharing upstream.
      instructions: |
        Review this change's requirements, implementation decisions,
        and verification evidence. Draft feedback with source references
        and mark uncertainty. Do not submit feedback or change upstream
        requirements without separate approval.

  triggers:
    - on: change.apply.completed
      action: upstream-feedback
      mode: suggest
```

Accepting the action produces a draft for you to read. Sending it anywhere, or changing the upstream requirements, stays a separate step you approve.

## Look up a hook from your own skills

Built-in skills receive their actions through the `openspec instructions` read they already make. Custom skills and orchestrators can look up any hook directly:

```bash
# In your terminal
openspec lifecycle actions --at change.apply.completed --json
```

```json
{
  "hook": "change.apply.completed",
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest"
  },
  "actions": [
    {
      "id": "verify-implementation",
      "mode": "auto",
      "title": "Check implementation against specs",
      "instructions": "Check whether the implementation satisfies the behaviors\ndescribed in this change's specs.\nInspect the code and relevant tests. Run focused tests\nwhere useful.\nReport missing behavior, untested scenarios, and any\nuncertainty, with supporting evidence.\nDo not modify any files."
    }
  ]
}
```

The command returns the actions for that hook in trigger order. It runs nothing. Pass `--store <id>` when the work lives in a [store](../multi-repo/stores.md). The full contract is in the [CLI reference](../reference/cli.md#openspec-lifecycle-actions).

## Lifecycle actions in a store

When a project's changes live in a [store](../multi-repo/stores.md), OpenSpec reads `lifecycle:` from the store's `openspec/config.yaml` only.

A repo whose `openspec/config.yaml` selects a store (a `store:` line) can't carry its own `lifecycle:` block. If it does, `openspec lifecycle actions` exits 1 and tells you to move the block into the store's config.

## Behavior and limitations

- **Where checks run:** Lifecycle-aware OpenSpec skills run configured actions at their hooks. Direct CLI operations, such as `openspec archive`, do not run them.
- **Who runs them:** OpenSpec supplies the instructions. Your agent runs the checks using its available tools and permissions.
- **When checks find a problem:** The agent follows your action's instructions, which can ask it to report findings or pause for input. Check results are not enforced by OpenSpec.
- **Invalid configuration:** Built-in skills stop before the relevant edits when they receive a lifecycle configuration error. Run `openspec lifecycle actions` to diagnose it.
- **Repeated runs:** OpenSpec does not remember which actions have run, been accepted, or been skipped. A resumed Apply can run before actions again, and applying an already-completed change can run completion actions again. Make actions safe to repeat.
- **Configuration changes:** Built-in skills read the configured actions once at the start of an operation and use that list for the rest of the run. Edits to `config.yaml` take effect on the next operation, not mid-run.

To choose between `lifecycle` and the other `config.yaml` fields, see [Which field to use](project-config.md#which-field-to-use). Every `lifecycle` field and validation rule is in [Project configuration (config.yaml)](../reference/configuration/config-yaml.md#lifecycle).
