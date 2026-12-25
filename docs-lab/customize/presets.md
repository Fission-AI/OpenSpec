# Presets

> Use the same OpenSpec setup in many projects.

A preset is a YAML file that holds an OpenSpec setup: a schema, plus any context, rules, operation guidance, and lifecycle actions. You keep presets in one place, called a preset collection, and link them from each project that uses them.

> [!IMPORTANT]
> Everyone who works in a project must [update OpenSpec](../start/installation.md) before you link a preset, and so must its CI. Older versions ignore the link without a warning.

## Create a preset

If your project already has the setup you want, turn it into a preset. Otherwise, write one.

### Use your project's setup

Run this in your project, with a name for the preset and a folder for the preset collection:

```bash
openspec preset extract strict-tdd ../openspec-presets
```

OpenSpec does three things:

- Moves your `rules`, `operations`, `lifecycle`, and default schema into the preset.
- Links the preset to your project.
- Switches changes in progress to the preset, if they use that schema.

Your `context` stays in your project.

### Write one yourself

**1. Create a preset collection.** It's a folder with your presets in `presets/`:

```
openspec-presets/
├── presets/
│   └── strict-tdd.yaml
└── schemas/
    └── tdd/
        ├── schema.yaml
        └── templates/
            └── ...
```

You need `schemas/` only if a preset uses a [schema of your own](schemas.md).

**2. Write the preset.** Use the same format as `config.yaml`:

```yaml
schema: spec-driven

rules:
  tasks:
    - Write a failing test before each implementation task
```

The file name is the preset's name, in kebab-case. Every preset must set `schema`.

## Link a preset

> [!WARNING]
> Read a preset before you link it. Your agent follows its instructions, and runs its `auto` lifecycle actions without asking you.

Run this in your project, with the preset's name and the preset collection's repo:

```bash
openspec preset add strict-tdd https://github.com/acme/openspec-presets
```

This adds the preset to `openspec/config.yaml`, at the repo's latest commit:

```yaml
presets:
  - repo: https://github.com/acme/openspec-presets
    sha: 3f9c2e1a7b5d4c0e9f8a1b2c3d4e5f6a7b8c9d0e
    use: [strict-tdd]
```

Commit that file. Everyone who works in the project gets the same version of the preset.

The [configuration reference](../reference/configuration/config-yaml.md#presets) explains each field.

### Try a preset before you share it

Link it from a folder on your machine:

```bash
openspec preset add strict-tdd ../openspec-presets
```

Edits to the preset take effect on your next command.

`config.yaml` gets the folder's path from its own folder, such as `../../openspec-presets`. If you give an absolute path, it gets that instead.

When the preset is ready, push the preset collection to a git repo. Then run `openspec preset add` again with the repo's URL, so that the link works for your teammates.

## Update presets

Move your project to the latest version of its presets:

```bash
openspec preset update
```

This updates `openspec/config.yaml`, and prints what changed so you can put it in your pull request. Changes in progress use the new version too.

If the update adds a workflow requirement that should apply only to new work,
[roll it out under a new preset name](schemas.md#roll-out-a-schema-change-without-blocking-work-in-progress).

Update before you link a preset that was added to the preset collection after you linked it. `openspec preset add` looks for presets at the commit your project already links.

## Get presets on another machine

OpenSpec downloads presets for you. After a teammate pulls your project, their next OpenSpec command downloads the preset collections it links.

- **Private repos**: OpenSpec uses your existing Git credentials.
- **CI**: if a preset collection is private, give the job read access to it, for example with a deploy key.
- **Agents in a sandbox**: if your agent can't go online, run `openspec list` in your own terminal to download the presets.
- **No internet access**: link a clone of the repo as a local folder instead.

## Choose a preset for a change

A new change uses the first preset you linked:

```bash
openspec new change add-login
```

To use another one, name it:

```bash
openspec new change add-login --preset lightweight-tdd
```

To use no preset, name a schema instead:

```bash
openspec new change add-login --schema spec-driven
```

A change keeps its preset until it's archived. To see which one it uses, run `openspec status --change add-login`:

```
Change: add-login
Schema: spec-driven
Preset: strict-tdd
```

Don't unlink a preset while a change is using it. Commands that work on that change stop until you link the preset again.

## Combine a preset with your project's settings

A change uses its preset's settings and your project's:

| Setting | What a change gets |
| --- | --- |
| `schema` | The preset's |
| `context` | The preset's, then the project's |
| `rules` | The preset's, then the project's |
| `operations` | The preset's, then the project's |
| `lifecycle` | The preset's actions, then the project's |

A change without a preset uses only your project's settings.

Give every lifecycle action its own name. If a preset and your project use the same one, your agent stops and tells you. To see all of them, run `openspec lifecycle actions`.

## Stop using presets

**1. Keep the schema.** If a change in progress uses a schema from your preset collection, copy that schema's folder to `openspec/schemas/` in your project.

**2. Switch your changes.** In the `.openspec.yaml` of each change in progress, replace `preset` with `schema`:

```yaml
schema: spec-driven
```

**3. Unlink the presets.** Remove `presets` from `openspec/config.yaml`. To keep any of a preset's other settings, copy them into that file.
