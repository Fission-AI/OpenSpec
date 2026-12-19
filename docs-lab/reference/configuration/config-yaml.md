# Project configuration (config.yaml)

> Every field of openspec/config.yaml: the schema, context, and rules this project plans with.

## Location

Each OpenSpec project keeps its config file at `openspec/config.yaml`, in the project root.

## Fields

| Key | Type | Required | Effect |
| --- | --- | --- | --- |
| `schema` | string | Yes | The workflow schema this project's changes follow |
| `context` | string | No | Injected into every artifact, apply, and archive |
| `rules` | map: artifact ID → list of strings | No | Extra rules added to one artifact's built-in guidance |
| `operations` | map: operation → guidance list | No | Advisory guidance for apply and archive work |
| `store` | string or map | No | Fallback OpenSpec root when this openspec/ is config-only |
| `references` | list | No | Stores whose specs are indexed into instructions |
| `skillsScope` | string: `project` | No | The team keeps OpenSpec's skills in this repo |
| `lifecycle` | map: `actions`, `triggers` | No | Agent actions attached to workflow hooks |
| `presets` | list | No | Presets this project's changes can use |

Invalid fields never fail a command. Each field is validated on its own, and a bad value is dropped with a warning. A file that cannot be read or is not valid YAML is ignored with a warning, except by `openspec validate`, which exits 1 so CI catches it.

Two fields are validated strictly instead: [`lifecycle`](#validation) and [`presets`](#presets).

What to write in these fields is covered in [Project configuration](../../customize/project-config.md).

### schema

The default for new changes without a preset. New local projects use [`spec-driven@2`](../schemas/spec-driven/index.md#direct-spec-editing). The earlier `spec-driven` workflow keeps using deltas. An existing change retains its [recorded workflow](change-metadata.md#schema). Run [`openspec schemas`](../cli.md#openspec-schemas) to list the available schema names.

### context

Free text injected into every artifact's instructions and supplied to apply and archive. The limit is 50KB, and a larger value is ignored with a warning.

### rules

Extra rules for one artifact, added to the schema's built-in guidance:

```yaml
rules:
  proposal:
    - Keep proposals under 500 words
```

Use `rules.specs` for the working specs in a direct proposal. Custom schemas can use their own artifact IDs as keys.

### operations

Advisory guidance for how apply and archive work is conducted, separate from artifact rules:

```yaml
operations:
  apply:
    guidance:
      - Keep test summaries concise
```

Only `apply` and `archive` are read.

### store

A store id used as the OpenSpec root, consulted only when this openspec/ directory is config-only (no specs/ or changes/). It is a fallback, never an override. The full ladder is [Root resolution](../../multi-repo/stores.md#where-artifacts-get-created-when-using-stores).

The value is a store id, or a map:

```yaml
store:
  id: team-plans
  checkout: dedicated
```

| Key | Type | Required | Meaning |
|---|---|---|---|
| `id` | string | Yes | The store id. |
| `checkout` | `shared` or `dedicated` | No | Which checkout of the store this project uses. Default `shared`. |

- **`shared`**: use the registered checkout (default). A plain `store: team-plans` means the same.
- **`dedicated`**: use a checkout bound to this project with [`openspec store bind`](../cli.md#openspec-store-bind).

Unknown keys or checkout values are invalid. Older CLI versions do not support the map form.

See [Using stores with Git worktrees](../../multi-repo/stores.md#using-stores-with-git-worktrees) for setup and troubleshooting.

### references

Store ids whose specs this project's work draws on. An index of each store's specs (id, summary, fetch command) is added to instructions output. Spec content is never inlined, and root resolution is never affected. An entry is a store id or a map with `id` and an optional `remote` clone source:

```yaml
references:
  - platform-specs
  - id: billing-specs
    remote: git@github.com:acme/billing-specs.git
```

### skillsScope

`skillsScope: project` records that your team keeps OpenSpec's skills in this repo. `openspec update` writes it when you choose **Keep in this project**, and it stops asking once the file is committed and pulled. To move the repo to the [global skills](../../start/setup.md#move-an-existing-project-to-the-global-skills) later, run `openspec init --scope global`, which also removes this line. Removing the line by hand moves nothing: update asks the question again.

### lifecycle

Named agent actions (`actions`) and the hooks they attach to (`triggers`). OpenSpec returns the matching actions to the skills and commands that ask for a hook, and runs nothing itself. What these actions are for is covered in [Lifecycle actions](../../customize/lifecycle-actions.md).

```yaml
lifecycle:
  actions:
    check-requirements:
      title: Check linked requirements before implementation
      description: Flag missing or conflicting requirements from the linked issue.
      instructions: |
        Read the change's planning artifacts and its linked issue.
        If no issue is linked, skip this action.
        Report missing or conflicting requirements and ask how to proceed.
        If the issue cannot be accessed, report that limitation.
  triggers:
    - on: change.apply.before
      action: check-requirements
      mode: suggest
```

`lifecycle` accepts only the keys `actions` and `triggers`. Both are optional.

#### actions

A map from action id to action. An action id is kebab-case (`check-requirements`).

| Key | Contract |
| --- | --- |
| `instructions` | Required. A non-empty string the agent follows. |
| `title` | Optional. A non-empty string the agent shows when it offers the action. Default: the action id. |
| `description` | Optional. A non-empty string shown with the title. |

#### triggers

A list. Each trigger attaches one action to one hook.

| Key | Contract |
| --- | --- |
| `on` | Required. A hook name: a built-in hook, or a custom hook. |
| `action` | Required. An action id from `lifecycle.actions`. |
| `mode` | Required. `suggest` (offer and wait for the user's answer, then follow only if they accept) or `auto` (follow without asking). |

The built-in hooks are `change.create.before`, `change.create.completed`, `change.apply.before`, `change.apply.completed`, `change.archive.before`, and `change.archive.completed`. A custom hook is `custom.` followed by dot-separated kebab-case segments, such as `custom.security-review.completed`.

Actions at one hook keep the order of their triggers. One action can have triggers on several hooks.

#### Validation

Any of these makes the whole `lifecycle:` block invalid:

- `lifecycle:` written more than once at the top level of the file
- A YAML alias inside `lifecycle:` that can't be loaded, such as `*missing`
- An unknown key at any level, including future fields such as `command:`
- `policy` on a trigger, which is not supported yet
- A duplicate action id, including a duplicate YAML key
- Two triggers with the same `on` and `action`
- A trigger missing `on`, `action`, or `mode`
- A trigger whose `action` names no action in `lifecycle.actions`
- A `mode` other than `suggest` or `auto`
- Missing or empty `instructions`, or an empty `title` or `description`
- An action id that isn't kebab-case
- A hook name that isn't built in and doesn't start with `custom.`, or a malformed custom hook (`custom.`, `custom..foo`, `custom.Foo`)

An invalid block loads no actions:

- `openspec lifecycle actions` exits 1 and lists each problem.
- `openspec validate --all` reports the problems on a failing `config/lifecycle` item and exits 1.
- `openspec instructions create`, `openspec instructions apply --change <id>`, and `openspec instructions archive --change <id>` report the invalid block and still exit 0. With `--json`, they return `lifecycleError` in place of `lifecycle` and leave the rest of the output unchanged. In text mode, they print the problems under `### Lifecycle Config Error`.

Commands that do not use lifecycle configuration (such as `openspec list`, `openspec status`, `openspec archive`, and artifact-specific `openspec instructions <artifact> --change <id>`) ignore the `lifecycle:` block, valid or not.

#### Stores

For a project whose root is a [store](../../multi-repo/stores.md), `lifecycle:` is read from the store's `openspec/config.yaml` only. Repo and store configs are never merged.

A repo `config.yaml` that selects the store with `store:` can't carry `lifecycle:`. A block there is reported as invalid, with a message to move it into the store's config.

### presets

The presets this project's changes can use. What presets are for is covered in [Presets](../../customize/presets.md).

```yaml
presets:
  - repo: https://github.com/acme/openspec-presets
    sha: 3f9c2e1a7b5d4c0e9f8a1b2c3d4e5f6a7b8c9d0e
    use: [strict-tdd, lightweight-tdd]
  - path: ../../my-presets
    use: [experimental]
```

Each entry is one preset collection, from a git repo or a local folder:

| Key | Contract |
| --- | --- |
| `repo` | Required for a git repo. An HTTPS URL with no username or password, or an SSH URL with no password. |
| `sha` | Required for a git repo. The full hash of the commit to use. |
| `path` | Required for a local folder. The folder's absolute path, or its path from the folder that holds `config.yaml`. |
| `use` | Required. The names of the presets to link, at least one. |

The first preset in the list is the default for new changes.

A name must match its file in the preset collection's `presets/` folder exactly, including capital letters. Two presets with the same name can't be linked.

#### Preset files

A preset is `presets/<name>.yaml` in a preset collection. It can set these fields:

| Key | Contract |
| --- | --- |
| `schema` | Required. The name of a schema in the preset collection's `schemas/` folder, or of a built-in schema. If both have that name, the preset collection's is used. |
| `context`, `rules`, `operations`, `lifecycle` | Optional. Same as in `config.yaml`. |

Any other field is an error.

#### Downloads

OpenSpec uses Git to download each commit once, into a `presets` folder in its data directory:

| Platform | Folder |
| --- | --- |
| macOS, Linux | `~/.local/share/openspec/presets/` |
| Windows | `%LOCALAPPDATA%\openspec\presets\` |

If `XDG_DATA_HOME` is set, the folder is `$XDG_DATA_HOME/openspec/presets/` on every platform. You can delete it at any time.

#### Errors

A problem with any linked preset stops commands that use the project, until you fix it or remove the link. That includes a value in a preset that OpenSpec would ignore with a warning in `config.yaml`, such as `rules` that aren't a list. With `--json`, the error's `code` starts with `preset_`. `openspec init`, `openspec update`, and `openspec doctor` still run.

#### Stores

For a project whose root is a [store](../../multi-repo/stores.md), `presets` is read from the store's `openspec/config.yaml`. A repo `config.yaml` that selects the store with `store:` can't set `presets`.

## Example

A filled-in config.yaml:

```yaml
schema: spec-driven

context: |
  Designs and tasks must cover Windows, macOS, and Linux
  Write all artifacts in Spanish

rules:
  proposal:
    - Keep proposals under 500 words
    - Always state what is out of scope
  tasks:
    - Break tasks into chunks of max 2 hours

operations:
  apply:
    guidance:
      - Keep test summaries concise
  archive:
    guidance:
      - Summarize the archive outcome before finishing
```

## Legacy names

`openspec/config.yml` is read as an alias when `config.yaml` does not exist. When both files exist, `config.yaml` wins and `config.yml` is ignored. `openspec init` creates `config.yaml`.
