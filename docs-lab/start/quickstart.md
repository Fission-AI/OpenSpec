# Quickstart

> Your first change, from idea to archived, in a new or existing project.

Before you start, you need the CLI on your machine ([Installation](installation.md)) and OpenSpec initialized in your project ([Set up your project](setup.md)).

## Start from an empty project

You can start without a chosen stack or a complete architecture. Initialize OpenSpec in your project folder, then ask your agent to explore the options with you. In your AI chat:

```text
Help me explore a task tracker from scratch. I have not picked a stack. Compare the options and help me choose the first behavior to build.
```

Decide what the first change needs and leave later architecture choices open. Ask your agent to propose that one change, then follow the steps below. You can revisit the architecture as the project grows.

## The loop at a glance

In a new project, you review the actual spec before your agent writes code. You can change a rule in that file and ask your agent to build from the new wording.

If your project already uses [delta specs](../reference/schemas/spec-driven/index.md#delta-specs-specmd), review the copy in the change folder instead. Archive applies those edits when you finish. [Switch an existing project](setup.md#switch-an-existing-project-to-direct-spec-editing) when your team is ready.

```mermaid
flowchart LR
    explore["1 · Explore<br/>think it through together"] --> propose["2 · Propose<br/>agent edits the spec"]
    propose --> review["3 · Review<br/>you correct the wording"]
    review --> apply["4 · Apply<br/>agent builds, task by task"]
    apply --> archive["5 · Archive<br/>file the finished plan"]
    archive -. "next change" .-> explore
```

Use the plain language prompts below in your AI chat. You can also [invoke a skill directly](../reference/supported-tools.md).

## Not sure what to ask? Start with `openspec`

`openspec` is the router skill, one entry point for anything OpenSpec. You don't need to learn the skill list. Invoke it and say what you want. It checks your project's real state, then answers you or hands the work to the skill built for it. Ask for several things at once and it does them in order, stopping wherever a step needs your OK.

Use it when you're not sure how to do something, want to know where a change stands, or want a few steps done together. When you already know the skill you want, invoke that skill directly.

| Tool | Invoke it |
|---|---|
| Claude Code, Cursor, Gemini CLI, GitHub Copilot, and most others | `/openspec` |
| Codex | `$openspec` |
| Kimi Code | `/skill:openspec` |

```text
/openspec what should I do next on add-rate-limiting?
/openspec how do I make proposals always list what's out of scope?
/openspec finish the tasks on add-rate-limiting, then archive it
```

It's installed with every [profile](../customize/profiles.md). If a request needs a skill you haven't installed, it tells you which skill to add.

## Step 1: Explore

Think the idea through with your agent before you ask for a plan. In your AI chat:

```text
Help me explore how rate limiting should work in this app.
```

Explore is a thinking mode. The agent investigates your codebase, asks the questions that matter, sketches options, and challenges assumptions. It never writes code. It writes nothing else unless you ask it to capture what you decided, or say yes when it offers. The output is a sharper idea.

Stay here as long as the problem needs. When the shape feels right, hand it off:

```text
Propose the change we just discussed.
```

That line starts propose for you, carrying everything you settled. Skip the first prompt in step 2.

## Step 2: Propose

If you skipped Explore, ask your agent for a specific change in chat.

```text
Propose a change to limit each account to 100 requests per minute.
```

Propose writes the rule and an example in the spec, then stops before implementation. It also creates the plan.

```text
openspec/
├── specs/rate-limiting/spec.md        the rule and examples
└── changes/add-rate-limiting/
    ├── proposal.md                    why this matters and which specs to read
    ├── design.md                      technical decisions, if needed
    └── tasks.md                       the implementation checklist
```

**Work where you are.** The same prompt works on main, on a branch, in a worktree or without Git. Anyone sharing this specs folder sees the proposed wording immediately.

## Step 3: Review and correct the plan

Read `proposal.md` for the reason, then open the spec it names. Check an example at the limit. What should happen when the same account sends request 101?

Suppose the spec allows 100 requests **per device**. Two devices could send 200 requests. Edit the spec yourself or ask your agent in chat.

```text
Make the limit per account. Show what happens when one device sends
60 requests and a second device on the same account sends 41.
```

The spec should now say that the second device's last request fails. Check that `tasks.md` covers that case.

**Optional terminal check.** To compare the listed specs with the current Git commit, run this in your terminal.

```bash
openspec show add-rate-limiting --diff
```

The comparison includes all local edits to those files. After committing, use your usual commit or pull request view. Without a Git commit, the command points you to the current files.

## Step 4: Apply

Once the spec reads the way you want, ask in chat.

```text
Apply the add-rate-limiting change.
```

The agent reads the latest wording and works through `tasks.md`. You can start a new chat or resume an interrupted change with the same prompt. The checkboxes record progress.

**Changed your mind?** Revise the rule, its example and any affected tasks before you continue. If you abandon the change, undo its spec edits too. Deleting the change folder leaves the spec as you wrote it.

## Step 5: Archive

Once the implementation matches the spec and the tasks are complete, ask in chat.

```text
Archive the add-rate-limiting change.
```

Archive moves the plan into history. The spec stays exactly as you reviewed it.

```file-steps
## Before archive
> The rule and its example have been in the spec since Propose.
  openspec/
  ├── specs/
  │   └── rate-limiting/
  │       └── spec.md                          100 requests per account
  └── changes/
      └── add-rate-limiting/
          ├── proposal.md
          └── tasks.md                         every box checked

## After archive
> Archive moves the change folder and leaves the working spec alone.
  openspec/
  ├── specs/
  │   └── rate-limiting/
  │       └── spec.md                          100 requests per account
  └── changes/
-     └── add-rate-limiting/
+     └── archive/
+         └── 2026-08-08-add-rate-limiting/
+             ├── proposal.md
+             └── tasks.md
```

### Keep or prune archived changes

`openspec/changes/archive/` keeps the proposal, tasks and any design. Older changes may also contain a `specs/` folder with the deltas Archive applied.

- **Keep the whole change folder** to keep the reasoning and task history in this checkout.
- **For older changes**, you can remove the archived `specs/` folder if Git holds your spec history. Commit the archive first, then delete `openspec/changes/archive/<change>/specs/`. The proposal, design, and tasks remain in the checkout. `openspec validate --archived` still works because it checks task completion, not applied deltas.
- **Remove the whole change folder** only when you no longer need its proposal, design, or task history in the checkout. The current specs do not change, but `openspec validate --archived` and searches of the checkout no longer include that change.

> [!WARNING]
> Keep the archive commit in your repository history if you want Git to retain the deleted files. Squashing the archive and cleanup commits together removes that intermediate snapshot.

OpenSpec does not prune archived changes automatically or provide a retention setting.

## Going further

- [Spec-driven workflow](../reference/schemas/spec-driven/index.md) covers both ways to write specs.
- [Profiles](../customize/profiles.md): optional workflows beyond the core set (verify before archive, incremental planning).

## Advanced guides

<!-- Planned pages, not yet written or in the README page map. Listed here so the quickstart routes to them once they exist. -->

Not written yet; guides we plan to add:

- **Prototype first**: spike the code before any spec, then backfill the proposal from what the prototype taught you.
- **Building iteratively**: a sequence of small changes instead of one big proposal.
- **Revising an implemented change**: the plan needs to move again after apply, but the change hasn't merged or archived yet.
