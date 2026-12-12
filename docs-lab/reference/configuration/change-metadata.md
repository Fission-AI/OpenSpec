# Change metadata (.openspec.yaml)

> The supported fields and validation rules for the metadata stored with each change.

## Location

Each change keeps its metadata at `openspec/changes/<change-name>/.openspec.yaml`, next to its artifacts. Creating a change writes the file with `created` and either `schema` or `preset` filled in.

## Fields

| Key | Type | Required | Effect |
| --- | --- | --- | --- |
| `schema` | string | Unless `preset` is set | The workflow schema this change follows |
| `preset` | string | No | The preset this change uses, in place of a schema |
| `created` | string, YYYY-MM-DD | No | Records the date the change was created |
| `goal` | string | No | Records what the change sets out to do |
| `affected_areas` | list of strings | No | Records the areas the change expects to touch |
| `initiative` | map: `store` and `id` | No | Records the initiative this change belongs to |
| `skip_specs` | boolean | No | Declares the change makes no spec deltas, so zero deltas validate |
| `retire_capabilities` | boolean | No | Authorizes archive to delete a capability this change empties |

### schema

The workflow schema this change follows. It is set when the change is created and wins over the project config, so a change keeps its schema even if `openspec/config.yaml` changes afterwards. Run [`openspec schemas`](../cli.md#openspec-schemas) to list the available schema names.

### preset

The name of the [preset](../../customize/presets.md) this change uses. The change gets its schema from the preset, so `schema` isn't needed. If both are set, `schema` is ignored.

The preset must be linked in `openspec/config.yaml`. If it isn't, commands that work on the change stop with an error.

### initiative

The initiative this change belongs to, as a store id and an initiative id, both kebab-case:

```yaml
initiative:
  store: platform-specs
  id: unify-billing
```

Keys other than `store` and `id` are rejected. No command reads the link today.

### skip_specs

Declares that the change has no local deltas. In [direct proposals](../schemas/spec-driven/index.md#direct-spec-editing), OpenSpec sets this automatically and still validates the working specs listed in `proposal.md`.

In the older workflow, set this for work with no effect on specified behavior. Validation accepts zero deltas and counts skipped spec artifacts as complete. Files under the change folder's `specs/` directory conflict with this marker.

### retire_capabilities

Authorizes archive to retire a capability. When this change's REMOVED deltas take away the last requirement a capability has, archive deletes that capability's main spec instead of stopping. The flag exists because the deletion is only recoverable from git, so it stays the author's call.

### Extension keys

A top-level key that starts with a lowercase `x-` is yours, for data another tool or your team keeps beside the change, such as a tracker id or an owner:

```yaml
schema: spec-driven
x-tracker: SB-5497
x-jiraKey: ABC-1
x-owner:
  team: payments
```

- **Name**: the lowercase `x-` prefix followed by at least one character, with no whitespace anywhere. Any case or spelling works after the prefix, so `x-jiraKey` and `x-trackerID` qualify. `X-Tracker`, a bare `x-`, and `x- tracker` do not, and are reported as unknown keys.
- **Value**: any YAML value. OpenSpec does not read or validate it, and it changes no behavior.
- **Scope**: top-level only. An `x-` key inside `initiative` is still rejected, like any other key there.
- **Validation**: extension keys are never reported as unknown, so `openspec validate --strict` passes on a change that carries them.
- **Archive**: the file moves with the change unchanged, extension keys included.

## Example

A filled-in .openspec.yaml:

```yaml
schema: spec-driven
created: 2026-08-14
goal: Add magic-link login to the API
affected_areas:
  - auth
  - api
```

## Validation

The file is validated whenever a command writes or reads it. A write that fails validation throws and writes nothing. Reading an existing file fails on invalid YAML, a field that breaks its contract, or a schema name that is not available. A missing file is not an error, and the change is treated as having no metadata.

Unlike [config.yaml](config-yaml.md), bad values are never dropped with a warning. A metadata error stops the command.

- **Unknown top-level keys**: OpenSpec ignores them. `status`, `instructions`, `validate`, and `archive` report that they have no effect. JSON output carries the warning in its structured result. [Extension keys](#extension-keys) are not unknown and are never reported.
- **Strict validation**: `openspec validate --strict` treats an unknown-key warning as a failure. A change whose only extra keys are extension keys passes.
