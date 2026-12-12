# Answers to common questions

Check an answer against the CLI's own help (`openspec <command> --help`) before you rely on a flag.

## Where things live

- `openspec/specs/<capability>/spec.md`: how the system behaves today, as requirements with scenarios.
- `openspec/changes/<name>/`: one planned change. Usually `proposal.md`, `specs/` (the spec updates), `design.md` (optional), and `tasks.md`.
- `openspec/changes/archive/`: finished changes.
- `openspec/config.yaml`: the project's schema, workflow guidance, and linked presets.

## Checking things

- What is in progress: `openspec list`. The specs: `openspec list --specs`.
- Where one change stands: `openspec status --change "<name>"`.
- Read a change or a spec: `openspec show "<name>"`.
- Check the files are well formed: `openspec validate "<name>"`, or `openspec validate --all`.
- A dashboard of everything: `openspec view`.

## Setting things up

- Set up a project, or add an agent to it: `openspec init`.
- Choose which skills are installed: `openspec config profile`, then `openspec update` in each project.
- Refresh the skills after upgrading OpenSpec: `openspec update`.
- See or change the artifact workflow: `openspec schemas` lists the schemas, `openspec templates` shows where each artifact's template comes from.
- Use the same setup in several projects: share it as a preset.

### Write project guidance in `openspec/config.yaml`

Keep a line only if it changes how the agent writes artifacts or carries out a workflow. Leave out general project documentation and facts the agent can read from the code, such as the tech stack.

- Put shared constraints in `context`. Every artifact gets them, as do create, apply, and archive.
- Put instructions for one artifact under `rules`, keyed by its ID in the project's schema.
- For how to apply or archive a change, use `operations.apply.guidance` or `operations.archive.guidance`.

```yaml
schema: spec-driven
context: |
  Write all artifacts in Spanish.
rules:
  proposal:
    - State what is out of scope.
```

Before editing, check for `<root.path>/openspec/config.yaml`, then `config.yml`. Read and update the existing file if present. Preserve unrelated settings and edit only after the user approves the wording.

### Set up checks and actions

Configure `lifecycle` in the project's `openspec/config.yaml`, or in the selected store's config. Define each action under `actions` with `instructions` and an optional `title` and `description`. Under `triggers`, add `on`, `action` (the action ID), and `mode`.

Choose `on` based on when the user wants the action to run. Use `change.create.before` or `change.create.completed` for creation, `change.apply.before` or `change.apply.completed` for implementation, and `change.archive.before` or `change.archive.completed` for archiving. Create completes before the first planning artifact. Use `auto` to run the action automatically or `suggest` to ask first.

Preserve existing actions and triggers. Confirm the proposed configuration with the user before editing. Validate it with `openspec lifecycle actions`, adding `--store <id>` for a selected store.

## Stores

A store is a separate OpenSpec repository registered on this machine, for specs that live outside the code. `openspec store --help` lists its commands. Most commands accept `--store <id>` to work in a store instead of this project.

## Something is wrong

- Run `openspec doctor` and read what it reports.
- To tell the maintainers, use `openspec feedback "<message>"`, after the user approves the message.
