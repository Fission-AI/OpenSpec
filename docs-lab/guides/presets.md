# Presets across repos

> Run one OpenSpec setup in many repos: what to put in a preset collection, how to roll it out, and how to change it later.

A preset collection is a git repo that holds your team's presets. Each code repo links the presets it uses, at a commit you choose.

The [Presets](../customize/presets.md) page shows how to create and link a preset. This page covers the decisions around it.

## Choose presets, a store, or both

| You want | Use |
| --- | --- |
| Every repo to plan changes the same way | A preset collection |
| One plan for a feature that touches several repos | A [store](../multi-repo/stores.md) |
| Both | A store that links presets |

You can add presets to a store in its `openspec/config.yaml`. A repo that points to the store can't link to presets in its own `config.yaml`.

## Decide what goes in a preset

A change gets its preset's settings, then the repo's own. Split them like this:

- **In the preset**: the schema, rules, operation guidance, and lifecycle actions that every repo follows.
- **In each repo's `openspec/config.yaml`**: `context` that describes that repo, and rules only that repo needs.

Give the preset's lifecycle actions names a repo won't pick, such as `acme-run-tests`. If a preset and a repo use the same name, your agent stops and tells you.

[Combine a preset with your project's settings](../customize/presets.md#combine-a-preset-with-your-projects-settings) lists how each setting combines.

## Write one preset for each way of working

A change uses one preset. If your team plans features and fixes differently, write a preset for each and link both:

```yaml
presets:
  - repo: https://github.com/acme/openspec-presets
    sha: 3f9c2e1a7b5d4c0e9f8a1b2c3d4e5f6a7b8c9d0e
    use: [strict-tdd, lightweight-tdd]
```

Put the preset most changes use first. New changes use it unless you [name another](../customize/presets.md#choose-a-preset-for-a-change).

Keep the presets in one preset collection. Each repo then tracks one commit for all of them.

To link a preset you added to the preset collection later, run `openspec preset update` in the repo first. Then run `openspec preset add`.

## Roll it out to a repo

**1. Update OpenSpec.** Everyone who works in the repo must update, and so must its CI. Older versions ignore the link without a warning.

**2. Give access.** If the preset collection is private, each developer needs read access to it with their own Git credentials. CI needs it too, for example with a deploy key.

**3. Try it from a clone.** Link the preset from a folder on your machine, then create a change:

```bash
openspec preset add strict-tdd ../openspec-presets
openspec new change try-preset
```

The output has a `Preset:` line that names the preset.

**4. Link the repo.** Run the command again with the preset collection's URL, and commit `openspec/config.yaml`:

```bash
openspec preset add strict-tdd https://github.com/acme/openspec-presets
```

Changes already in progress stay as they are. Only new changes use the preset.

## Change a preset

A repo keeps the commit it linked until someone updates it. A change to a preset reaches each repo in its own pull request.

**1. Change the preset collection.** Review the pull request the way you review code. Agents follow a preset's instructions, and run its `auto` lifecycle actions without asking.

**2. Update each repo.** Run this in the repo, and commit `openspec/config.yaml`:

```bash
openspec preset update
```

It prints what changed in the presets. Put that in the pull request.

**3. Merge.** Changes in progress in that repo use the new version from then on.

Don't rename or delete a preset that repos link. `openspec preset update` stops in those repos, and leaves `openspec/config.yaml` unchanged.
