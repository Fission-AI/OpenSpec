# Overview

> Your options for customizing OpenSpec.

OpenSpec supports multiple customization options. This page shows what each one changes and when to use it.

## What you can customize

| Option | What it changes | Use it when |
|---|---|---|
| [Profiles](profiles.md) | Which workflows are installed | You want additional workflows and working patterns, or to remove workflows you don't need |
| [Project configuration](project-config.md) | The instructions injected into every workflow run: context, rules, and operation guidance (`config.yaml`) | You want changes planned your way, like tasks always including Playwright tests |
| [Lifecycle actions](lifecycle-actions.md) | Reusable actions at specific workflow checkpoints (`lifecycle:` in `config.yaml`) | You want a discrete step to happen at a particular point, like moving a linked issue to In Progress before implementation |
| [Schemas](schemas.md) | What OpenSpec produces: the artifacts, their order, and their templates | Changes should produce different planning files, sections, or formats |
| [Presets](presets.md) | Where a setup comes from: one shared file that many projects link | Several projects should work the same way |

## Not sure which to use?

Config and schemas are two levels of customization. Pick by how hands-on you want to get:

- **Start with [project configuration](project-config.md)**: it's lighter, and for most projects it's enough. You keep the standard artifacts and shape how normal work runs with context, rules, and operation guidance.
- **Add [lifecycle actions](lifecycle-actions.md) in `config.yaml` when checkpoint timing matters**: attach a named, reusable action to a specific point in the workflow, with its own `auto` or `suggest` mode.
- **Fork a [schema](schemas.md) when adding isn't enough**: config only adds on top of the core workflow. It can add a rule like "tasks always include tests," but it can't drop the design doc or rename a file. That's schema territory. Forking gives you your own copy to edit.

*"Fork" here means the `openspec schema fork` command, not forking a git repo. [Schemas](schemas.md) has the details.*

```mermaid
flowchart LR
    config["Project configuration<br/>(config.yaml)"]
    lifecycle["Lifecycle actions<br/>(lifecycle: in config.yaml)"]
    schema["Fork a schema<br/>(openspec schema fork)"]
    a["The workflows should know my stack and conventions"] --> config
    b["One artifact needs an extra rule, like tasks always including tests"] --> config
    e["A discrete action should run at a specific checkpoint"] --> lifecycle
    c["Different artifacts, file names, or document structure"] --> schema
    d["The built-in instructions say things my team does differently"] --> schema
```
