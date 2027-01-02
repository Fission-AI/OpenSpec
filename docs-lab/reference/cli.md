# CLI

> The `openspec` terminal commands.

<!-- Installing, updating, and uninstalling the CLI itself live in installation.md. -->

## Commands

**Set up**

| Command | What it does |
|---|---|
| [`openspec init`](#openspec-init) | Initialize OpenSpec in a project. |
| [`openspec update`](#openspec-update) | Update OpenSpec's installed instruction files. |
| [`openspec config`](#openspec-config) | View and change global configuration. |

**Changes and specs**

| Command | What it does |
|---|---|
| [`openspec list`](#openspec-list) | List changes, or specs with `--specs`. |
| [`openspec show`](#openspec-show) | Print a change or spec, as markdown or JSON. |
| [`openspec view`](#openspec-view) | One-screen dashboard of specs and changes. |
| [`openspec validate`](#openspec-validate) | Check changes and specs for structural issues. |
| [`openspec archive`](#openspec-archive) | Move a completed change to the archive and update the main specs. |

**Workflows and schemas**

Your agent runs most of these during the workflow.

| Command | What it does |
|---|---|
| [`openspec new`](#openspec-new) | Create a new change directory. |
| [`openspec status`](#openspec-status) | Artifact completion status for one or every active change. |
| [`openspec instructions`](#openspec-instructions) | Instructions for creating an artifact or a change, applying, or archiving. |
| [`openspec lifecycle`](#openspec-lifecycle) | List the lifecycle actions configured for each hook. |
| [`openspec templates`](#openspec-templates) | Resolved template paths for a schema's artifacts. |
| [`openspec schemas`](#openspec-schemas) | List available workflow schemas. |
| [`openspec schema`](#openspec-schema) | Inspect, fork, or create a schema (experimental). |
| [`openspec preset`](#openspec-preset) | Link presets to a project. |

**Multi-repo (beta)**

| Command | What it does |
|---|---|
| [`openspec store`](#openspec-store) | Create and manage stores: standalone OpenSpec repos registered on your machine. |
| [`openspec doctor`](#openspec-doctor) | Report relationship health for the resolved OpenSpec root. |
| [`openspec context`](#openspec-context) | Print the working context for the resolved OpenSpec root. |
| [`openspec workset`](#openspec-workset) | Compose, keep, and open personal working views. |

**Utilities**

| Command | What it does |
|---|---|
| [`openspec version`](#openspec-version) | Report the installed version and optionally check for an update. |
| [`openspec install`](#openspec-install) | Install the standalone `openspec`, which runs without Node.js. |
| [`openspec feedback`](#openspec-feedback) | Submit feedback about OpenSpec. |
| [`openspec completion`](#openspec-completion) | Install or generate shell completions. |

**Deprecated**

| Command | What it does |
|---|---|
| [`openspec change`](#openspec-change) | Noun form of show, list, and validate for changes. The CLI warns and points to the verb-first commands. |
| [`openspec spec`](#openspec-spec) | Noun form of show, list, and validate for specs, with the same warning. |

Every command takes `-h, --help`. The bare `openspec` command also takes:

- `-V, --version`: print the CLI version.
- `--no-color`: disable colored output.

## openspec init

Initializes OpenSpec in a project.

```bash
openspec init                        # current directory, interactive tool picker
openspec init --tools claude,cursor  # set up specific tools, no prompts
openspec init --tools none           # openspec/ structure only, no tool files
```

With no `--tools`, init prompts you to pick tools in an interactive terminal. Outside one, it sets up the tools it detects in the project. With none detected it exits 1 and lists the valid ids, unless the [global skills](../start/setup.md#install-the-skills-once-for-every-project) are installed: then the project uses those.

**Store-only repositories**

When `openspec/config.yaml` contains a `store:` line and the repo has no local specs or changes, run init from the repository root:

```bash
# install Claude Code integration files in the code repo
openspec init --scope project --tools claude
```

- **Integration files**: written in the code repo.
- **`openspec/config.yaml`**: preserved byte-for-byte.
- **`openspec/specs/` and `openspec/changes/`**: not created in the code repo.

Running init from a subdirectory exits 1 and tells you to run it from the repository root. `--language` also exits 1 because the language belongs in the external store's config. Run init in the store root or edit that config directly.

**Arguments**

| Argument | What it is |
|---|---|
| `path` | The project directory to initialize. Default: current directory. Created if missing. |

**Options**

| Flag | Effect |
|---|---|
| `--tools <tools>` | Comma-separated [tool ids](supported-tools.md), `all`, or `none`. Skips prompts. Without `--force`, init exits 1 if it would discard global skill edits. |
| `--language <language>` | Add a language instruction to a new project config. Rejected when the repo's `store:` line points to an external store. |
| `--force` | Clean up legacy files and discard affected global skill edits without asking. |
| `--profile <profile>` | Override the global config profile for this run: `core` (the standard workflow set) or `custom` (the workflows saved in global config). |
| `--no-animation` | Show a static welcome screen instead of the animated one. |
| `--copilot-cloud`, `--no-copilot-cloud` | Write, or don't write, the files GitHub's hosted Copilot agent needs. They need the skills in the project. See [GitHub Copilot](supported-tools.md#github-copilot). |
| `--scope <scope>` | Install skills for this machine (`global`) or commit them with the repo (`project`). |

Existing projects with their own skills keep them unless you specify `--scope global`.

When switching to global skills, OpenSpec installs them before removing the copies in your project.

For new projects, OpenSpec chooses where to install skills in this order.

1. `--scope`
2. `OPENSPEC_SKILLS_SCOPE`
3. The machine's `skillsScope` setting

By default, skills are installed globally unless your tool requires project skills or you enable hosted Copilot.

**Output**

With the skills in the project (`--scope project`), OpenSpec writes them once, to `.agents/skills/`. Tools that need them get links in their own folder. Windows uses copies.

```
▌ OpenSpec structure created
✔ Setup complete for Claude Code

OpenSpec Setup Complete

Created: Claude Code
7 skills in .agents/skills/ (also in .claude/skills/)
Config: openspec/config.yaml (schema: spec-driven)

Getting started:
  Start your first change: /openspec-propose "your idea"
```

With the skills on this machine, the summary line reads `7 skills in ~/.agents/skills/ for every project on this machine` and the project holds only `openspec/`.

`--tools none` creates only the `openspec/` folder and sets up no tool. On an already-initialized project, init rewrites the installed files in place and the summary reads `Refreshed: Claude Code` with `Config: openspec/config.yaml (exists)`.

**Exit codes**

- `0`: setup completed.
- `1`: invalid `--tools`, `--profile` or `--scope` value (or `OPENSPEC_SKILLS_SCOPE`), a non-interactive run with no tools detected and no `--tools`, a global install that failed or that none of the selected tools can use, or an invalid store-only invocation.

## openspec update

Updates OpenSpec's installed instruction files.

```bash
openspec update             # refresh tools whose files are older than the CLI
openspec update --force     # rewrite files even when they're current
openspec update --dry-run   # list what an update would change, and change nothing
```

**Which skills get updated**

Update installs the skills that match your current CLI version.

| Where your skills are installed | Where to run `openspec update` |
|---|---|
| In your project | In that project |
| Globally | Outside a project or in a project that uses global skills |

Updating project skills leaves global skills unchanged unless you choose to switch.

**Switching to global skills**

Use this command to [move an existing project to global skills](../help/upgrade-to-2-1.md#switch-to-global), even after saving a project preference.

```bash
openspec init --scope global
```

If your project has its own skills and you haven't saved a preference, `openspec update` also offers this choice in a terminal. Press Enter to keep skills in the project. Automated updates keep skills where they are.

**Edited global skills**

OpenSpec asks before replacing or deleting global skill files you've edited or files it can't verify.

Declining keeps both your global and project skills unchanged. Use `--force` to discard those edits without asking, including in scripts.

**Arguments**

| Argument | What it is |
|---|---|
| `path` | The project directory to update. Default: current directory. |

**Options**

| Flag | Effect |
|---|---|
| `--force` | Rewrite skills even when they're up to date. Discards affected global edits without switching scope. |
| `--dry-run` | Show what would change without writing files or asking questions. Skips the CLI upgrade check. |
| `--json` | Print the dry-run result as JSON. Requires `--dry-run`. |

Set `OPENSPEC_NO_UPDATE_CHECK=1` to skip the CLI upgrade offer.

**Previewing an update**

See which files OpenSpec would add, update or delete.

```bash
openspec update --dry-run
```

```
2 file(s) would change:
  update  .agents/skills/openspec-propose/SKILL.md  (openspec)
  add     ~/.config/openspec/config.json  (openspec)
```

The preview also shows global skills that could change if you choose to switch. Use `--dry-run --force` to preview a forced update.

**JSON output**

`--dry-run --json` prints the plan as one JSON document.

```json
{
  "changes": [
    { "path": ".agents/skills/openspec-propose/SKILL.md", "action": "update", "tool": "openspec" },
    { "path": "~/.config/openspec/config.json", "action": "add", "tool": "openspec" }
  ],
  "notes": [],
  "failures": [],
  "asks": false
}
```

| Field | What it holds |
|---|---|
| `changes[].path` | Project-relative path. Files outside the project, such as the global config, use `~/...` or an absolute path outside home. |
| `changes[].action` | `add`, `update`, or `delete`. A file whose new bytes match the old ones is not listed. |
| `changes[].tool` | The configured tool the file belongs to, such as `claude`. Files that belong to no one tool are `openspec`: the shared skills in `.agents/skills/`, the global config, and legacy-artifact cleanup. |
| `globalSkills` | Present only when global skills could change. See the example below. |
| `notes[]` | `{ code, message }` for prompts and warnings. Empty for an ordinary refresh. |
| `failures[]` | `{ tool, error }` for each problem OpenSpec can detect before writing. Other tools are still planned. |
| `asks` | Whether an interactive update would prompt the user. Always `false` with `--force`. Excludes the CLI upgrade prompt. |

Check the exit code and `failures` even when `asks` is `false`.

**Global skill changes**

This part of the plan shows an update that could replace an edited global skill.

```json
{
  "globalSkills": {
    "write": "possible",
    "changes": [
      {
        "path": "~/.agents/skills/openspec-propose/SKILL.md",
        "action": "update",
        "edit": "edited"
      }
    ]
  }
}
```

| Field in `globalSkills` | What it holds |
|---|---|
| `write` | Whether the global changes happen automatically or require a choice. |
| `changes[]` | Each affected file's `path`, `action` and `edit` status. |
| `toolSelectionPending` | `true` when you haven't selected your tools yet. Only shared skill files are shown. |

| `write` | Meaning |
|---|---|
| `definite` | OpenSpec plans to make these changes automatically. |
| `possible` | The changes depend on your answer to a prompt. |

| `edit` | Meaning |
|---|---|
| `clean` | No edits detected, or the file is new. |
| `edited` | The file differs from the known installed version. |
| `unknown` | OpenSpec cannot verify whether the file has been edited. |

With `--force`, both `edited` and `unknown` files can appear in a `definite` update.

**Errors**

A failure before planning still prints one JSON document with the empty plan and a `status` array containing `severity`, `code` (`update_error`), and `message`. The exit code is 1.

**Output**

When every tool's files match the CLI version:

```
✓ All 1 tool(s) up to date (v1.7.0)
  Tools: claude

Use --force to refresh files anyway.
```

When a tool's files came from an older CLI (or with `--force`, which prints `Force updating 1 tool(s): claude` instead):

```
Updating 1 tool(s): claude (1.6.0 → 1.7.0)

✔ Updated Claude Code

✓ Updated: Claude Code (v1.7.0)
Tools: Claude Code
```

An update that touches an IDE-based tool, such as Cursor or Kiro, ends with `Restart your IDE to refresh skills.`

Without an `openspec/` directory or a global install, update fails.

```
✖ Error: No OpenSpec directory found. Run 'openspec init' first.
```

**Exit codes**

| Exit code | Meaning |
|---|---|
| `0` | Update completed, nothing needed updating, or a dry-run plan was produced. |
| `1` | Update failed or a dry-run plan could not be produced. |

If you decline a required replacement or OpenSpec can't prompt for approval, the update exits `1`.

A dry run can exit `0` and still report problems in `failures`.

## openspec config

Views and changes global configuration.

```bash
openspec config list                  # see current settings
openspec config set profile core      # change one value
openspec config profile               # interactive workflow picker
```

| Subcommand | What it does |
|---|---|
| `path` | Print the config file location. |
| `list` | Show all current settings. |
| `get <key>` | Print one value, raw and scriptable. |
| `set <key> <value>` | Set a value, coercing its type. |
| `unset <key>` | Remove a key so its default applies. |
| `reset` | Reset all configuration to defaults. |
| `edit` | Open the config file in `$EDITOR`. |
| `profile [name]` | Configure which workflows are installed. |

Config is global to your machine, stored as JSON where `config path` points: `$XDG_CONFIG_HOME/openspec/config.json` if set, else `~/.config/openspec/config.json` (macOS, Linux) or `%APPDATA%\openspec\config.json` (Windows). Every subcommand accepts `--scope <scope>`, but only `global` works today. Any other scope exits 1 with `Error: Project-local config is not yet implemented`.

### openspec config path

```bash
openspec config path
```

```
/Users/you/.config/openspec/config.json
```

### openspec config list

```bash
openspec config list          # readable settings plus profile summary
openspec config list --json   # raw config as JSON
```

**Options**

| Flag | Effect |
|---|---|
| `--json` | Print the config object as JSON. |

**Output**

Each setting, then a profile summary. It marks the profile as explicit or default and flags `delivery` as retired:

```
featureFlags: {}
profile: core
delivery: skills

Profile settings:
  profile: core (default)
  delivery: skills (retired in 2.0, ignored)
  workflows: propose, explore, apply, update, sync, archive (from core profile)
```

### openspec config get

```bash
openspec config get profile
```

**Arguments**

| Argument | What it is |
|---|---|
| `key` | The key to read. Dots reach nested values (`featureFlags.workspaces`). |

**Output**

The bare value, ready for scripts. Objects print as compact JSON:

```
core
```

**Exit codes**

- `0`: value printed.
- `1`: key has no value, and nothing is printed.

### openspec config set

```bash
openspec config set profile core
openspec config set featureFlags.workspaces true
```

**Arguments**

| Argument | What it is |
|---|---|
| `key` | The key to write, dotted for nested values. |
| `value` | The new value. `true`/`false` become booleans, numeric strings become numbers. |

**Options**

| Flag | Effect |
|---|---|
| `--string` | Store the value as a string, skipping type coercion. |
| `--allow-unknown` | Permit keys the schema doesn't know. |

**Output**

```
Set featureFlags.workspaces = true
```

`delivery` is still accepted, so older scripts keep working, but it no longer changes anything ([Upgrade to 2.0](../help/upgrade-to-2.md)):

```
Set delivery = "skills"
Note: delivery no longer changes anything; OpenSpec 2.0 installs skills only.
```

Unknown keys and invalid values fail with exit 1 before anything is saved:

```
Error: Invalid configuration key "bogus.key". Unknown top-level key "bogus".
Use "openspec config list" to see available keys.
Pass --allow-unknown to bypass this check.
```

```
Error: Invalid configuration - profile: Invalid option: expected one of "core"|"custom"
```

If the config file exists but does not hold a JSON object, whether because it is not valid JSON at all or because its root is something else such as `null` or an array, `config set`, `config unset` and `config profile` exit 1 and leave the file unchanged. Fix it with `openspec config edit`, or replace it with `openspec config reset --all`:

```
Error: /home/you/.config/openspec/config.json could not be parsed, so it was left unchanged.
Fix it with "openspec config edit", or reset it with "openspec config reset --all".
```

Until it is fixed, telemetry and the background update check in `openspec update` stay off. An explicit `openspec version --check` still runs.

### openspec config unset

```bash
openspec config unset profile
```

Removes the key so the default applies again. Keys with built-in defaults always count as set, so this reports success even if you never set them:

```
Unset profile (reverted to default)
```

A key with no value at all prints `Key "featureFlags.nothere" was not set`. Both cases exit 0. A config file that cannot be parsed exits 1 instead, as for `config set`.

### openspec config reset

```bash
openspec config reset --all      # asks for confirmation
openspec config reset --all -y   # no prompt
```

**Options**

| Flag | Effect |
|---|---|
| `--all` | Required. Reset everything. |
| `-y, --yes` | Skip the confirmation prompt. |

**Output**

```
Configuration reset to defaults
```

Without `--all` it exits 1 and prints the usage line.

**Exit codes**

- `0`: reset done, or you answered no at the prompt.
- `1`: `--all` missing.
- `130`: prompt cancelled with Ctrl-C.

### openspec config edit

```bash
openspec config edit
```

Opens the config file in `$EDITOR` (falling back to `$VISUAL`), creating it with defaults first if missing. When the editor closes, the file is validated. Invalid JSON or an invalid config exits 1.

The editor value may carry arguments and quoted paths, for example `code --wait` or `"/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl" -w`. It is split into words without a shell, so `$VAR`, `~` and `;` are passed through literally. An editor that cannot start, or exits non-zero, prints a one-line error and exits 1.

With no editor configured it exits 1:

```
Error: No editor configured
Set the EDITOR or VISUAL environment variable to your preferred editor
Example: export EDITOR=vim
```

### openspec config profile

```bash
openspec config profile        # interactive picker (needs a terminal)
openspec config profile core   # apply the core profile directly
```

**Arguments**

| Argument | What it is |
|---|---|
| `name` | Optional profile name. Only `core` exists. It selects the core workflows. |

With no name, an interactive picker shows your current workflows, lets you change them (a checkbox list), prints the diff, and inside an OpenSpec project offers to run `openspec update` for you. Outside a terminal it exits 1:

```
Interactive mode required. Use `openspec config profile core` or set config via environment/flags.
```

**Output**

Changed config doesn't reach projects until they update:

```
Config updated. Run `openspec update` in your projects to apply.
```

**Exit codes**

- `0`: profile saved, or you kept current settings.
- `1`: unknown profile, no terminal, or the offered `openspec update` failed.
- `130`: picker cancelled with Ctrl-C.

## openspec list

Lists changes, or specs with `--specs`.

```bash
openspec list                    # active changes, most recently modified first
openspec list --archived         # archived changes
openspec list --all              # active and archived changes
openspec list --specs            # specs with requirement counts
openspec list --json             # machine-readable, includes the resolved root
```

Rows come from `openspec/changes/` and `openspec/specs/` under the resolved root. The default change listing skips `openspec/changes/archive/`.

**Options**

| Flag | Effect |
|---|---|
| `--specs` | List specs instead of changes. |
| `--changes` | List changes. This is the default. |
| `--archived` | List only archived changes. Can't be combined with `--specs`. |
| `--all` | List active and archived changes. Can't be combined with `--specs`. Takes precedence over `--archived`. |
| `--sort <order>` | `recent` (last modified first) or `name`. Default: `recent`. Specs always sort by name. |
| `--json` | Print JSON instead of the table. |
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |

**Output**

One row per change: name, task status, last modified. The status column reads `No tasks`, `2/5 tasks`, or `✓ Complete`.

```
Changes:
  add-rate-limit     No tasks      just now
```

`--all` groups active and archived changes under separate headings. Each group uses the selected sort order:

```
Changes:
  add-rate-limit     No tasks      just now

Archived Changes:
  2026-08-10-add-login     ✓ Complete    2d ago
```

```
Specs:
  api     requirements 1
```

`--json` adds task counts and a `status` of `no-tasks`, `in-progress`, or `complete`:

```json
{
  "changes": [
    {
      "name": "add-rate-limit",
      "completedTasks": 0,
      "totalTasks": 0,
      "lastModified": "2026-08-11T13:44:40.171Z",
      "status": "no-tasks"
    }
  ],
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest"
  }
}
```

With `--archived` or `--all`, every change object includes an `archived` boolean. The combined array uses the selected sort order. An archived change can still have an `in-progress` status when its tracked task file has unchecked tasks. Without either flag, the JSON shape stays unchanged.

An empty listing prints `No active changes found.`, `No archived changes found.`, `No changes found.`, or `No specs found.` and still exits 0.

A change is a directory directly under `openspec/changes/`. Unlike specs, changes cannot be nested in a namespace folder. A folder like `changes/mobile/` that only wraps a change (`changes/mobile/refresh-token/`) is listed with the status `not a change`, followed by a warning that names the nested directories. `--json` marks that entry with a `nested` array and adds a top-level `warnings` array. `show`, `status`, `validate` and `archive` refuse the folder with the same message. To fix it, move the change up and fold the namespace into its name:

```bash
mv openspec/changes/mobile/refresh-token openspec/changes/mobile-refresh-token
rmdir openspec/changes/mobile
```

**Exit codes**

- `0`: listing printed, even when empty.
- `1`: no OpenSpec root found (outside a project, no `--store`).

## openspec show

Prints a change or spec, as markdown or JSON.

```bash
openspec show add-rate-limit              # change: prints proposal.md
openspec show add-rate-limit --diff       # change: append requirement diffs
openspec show api                         # spec: prints spec.md
openspec show api --json --no-scenarios   # spec JSON without scenario text
```

With no name, show asks change or spec, then lists items to pick from. Outside an interactive terminal it exits 1 and prints the direct forms instead.

**Arguments**

| Argument | What it is |
|---|---|
| `item-name` | The change or spec to show, by folder name (`add-rate-limit`, `api`). |

**Options**

| Flag | Effect |
|---|---|
| `--json` | Print structured JSON instead of raw markdown. |
| `--type <change\|spec>` | Pick the type when a change and a spec share a name. |
| `--no-interactive` | Never prompt: a missing name becomes an error. |
| `--deltas-only` | JSON, change: restrict output to deltas. Change JSON is already delta-only, so output matches plain `--json`. |
| `--requirements-only` | Deprecated alias for `--deltas-only`. Warns on stderr. |
| `--diff` | Change: append per-requirement delta diffs. Ignored with a warning for specs. |
| `--requirements` | JSON, spec: keep requirement text, empty the `scenarios` arrays. |
| `--no-scenarios` | JSON, spec: same output as `--requirements`. |
| `-r, --requirement <id>` | JSON, spec: output one requirement by 1-based position. Can't combine with `--requirements`. |
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |

Flags that don't apply to the resolved type are ignored with a warning on stderr.

**Output**

Text mode is a raw passthrough: a change prints its `proposal.md`, a spec prints its `spec.md`.

```
# Add rate limiting

## Why
Unauthenticated clients can exhaust the API.

## What Changes
- Add per-client rate limiting to the public API.
```

For a change, `--diff` prints the proposal first, then a `Specifications Changed (diffs)` section. ADDED requirements include their full text. REMOVED requirements retain the authored Reason and Migration. RENAMED requirements show FROM and TO. MODIFIED requirements show a unified diff against the matching main requirement.

If a MODIFIED header matches only after folding case or whitespace, the output includes both the diff and a warning that archive matching is exact. If the main spec or requirement is missing, the output warns and prints the full delta block. A MODIFIED block with no textual difference prints `(no textual changes)`.

A change with `--json` is delta-shaped:

```json
{
  "id": "add-rate-limit",
  "title": "Add rate limiting",
  "deltaCount": 1,
  "deltas": [
    {
      "spec": "api",
      "operation": "ADDED",
      "description": "Add requirement: The API SHALL limit each client to 100 requests per minute.",
      "requirement": {
        "name": "Rate limit",
        "text": "The API SHALL limit each client to 100 requests per minute.",
        "scenarios": [
          {
            "name": "Client exceeds the limit",
            "rawText": "- **WHEN** a client sends its 101st request within a minute\n- **THEN** the API responds 429"
          }
        ]
      },
      ...
    }
  ],
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest"
  }
}
```

Each requirement carries its `name`, the header text after `Requirement:`. This is the name archive matches MODIFIED, REMOVED and RENAMED entries against. Each scenario carries its `name`, the header text after `Scenario:`. A closing `#` run on either header is not part of the name.

`--json --diff` keeps this top-level shape. A MODIFIED delta gains a `diff` string, a `warning` string, or both. Other operations are unchanged. An empty `diff` string means the main and delta blocks are textually identical.

A spec with `--json` lists its requirements with scenarios. Requirements and scenarios carry the same `name` fields as change JSON:

```json
{
  "id": "api",
  "title": "api",
  "overview": "Public HTTP API behavior.",
  "requirementCount": 1,
  "requirements": [
    {
      "name": "Health endpoint",
      "text": "The API SHALL expose a health endpoint.",
      "scenarios": [
        {
          "name": "Health check succeeds",
          "rawText": "- **WHEN** a client requests GET /health\n- **THEN** the API responds 200"
        }
      ]
    }
  ],
  "metadata": {
    "version": "1.0.0",
    "format": "openspec"
  },
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest"
  }
}
```

An unknown name suggests near matches: `Unknown item 'does-not-exist'. Did you mean: add-rate-limit, api?`. A name that matches both a change and a spec errors and asks for `--type`.

**Exit codes**

- `0`: item printed.
- `1`: unknown or ambiguous name, no name outside a terminal, an out-of-range `-r` index, `--requirements` combined with `-r`, or a delta or main spec cannot be read for `--diff`.

## openspec view

Prints a one-screen dashboard of specs and changes.

```bash
openspec view   # project summary in one screen
```

view prints the dashboard once and exits. It reads no keystrokes. Changes group by task progress: Draft (no tasks yet), Active (tasks underway, with a progress bar and percent), Completed (every task checked). Specs list with requirement counts, largest first.

**Options**

| Flag | Effect |
|---|---|
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |

**Output**

```
OpenSpec Dashboard

════════════════════════════════════════════════════════════
Summary:
  ● Specifications: 1 specs, 1 requirements
  ● Draft Changes: 1
  ● Active Changes: 0 in progress
  ● Completed Changes: 0

Draft Changes
────────────────────────────────────────────────────────────
  ○ add-rate-limit

Specifications
────────────────────────────────────────────────────────────
  ▪ api                            1 requirement

════════════════════════════════════════════════════════════

Use openspec list --changes or openspec list --specs for detailed views
```

A `Task Progress` summary line appears when any change has tasks underway.

Each active change also shows its schema and artifact states below its task progress bar:

```text
    └─ [spec-driven] proposal✓ specs→ design→ tasks✓
```

| Marker | Artifact state |
|---|---|
| `✓` | Its output exists. An existing tasks artifact is done even when its checklist is unfinished. |
| `→` | It is ready to create. |
| No marker | It is blocked by a missing dependency. |
| `(skipped)` | The change skips it. |

If a workflow cannot be loaded, view prints a warning and keeps that change's task progress visible. Run `openspec status --change <name>` to inspect the workflow separately. After `openspec view --store <id>`, pass the same `--store <id>` to status.

**Exit codes**

- `0`: dashboard printed.
- `1`: no OpenSpec root found (outside a project, no `--store`).

## openspec validate

Checks changes and specs for structural issues. A spec can pass, even with `--strict`, while its scenarios disagree with the code. To investigate a mismatch, see [Check a spec against shipped behavior](#check-a-spec-against-shipped-behavior).

```bash
openspec validate add-rate-limit   # one change or spec, by name
openspec validate --all            # every change and spec
```

With no name and no bulk flag, validate prompts you to pick items. Outside an interactive terminal it exits 1 and prints the bulk flags instead.

**Arguments**

| Argument | What it is |
|---|---|
| `item-name` | The change or spec to validate, by folder name (`add-rate-limit`, `api`). |

**Options**

| Flag | Effect |
|---|---|
| `--all` | Validate every change and spec, plus the `lifecycle:` block in `openspec/config.yaml` when one exists. |
| `--changes` | Validate every change. |
| `--specs` | Validate every spec. |
| `--archived` | Check task completion in archived changes, without validating their applied spec deltas. |
| `--strict` | Treat warnings as failures. |
| `--type <change\|spec>` | Pick the type when a change and a spec share a name. |
| `--json` | Print a structured report instead of text. |
| `--report <mode>` | Bulk output: `full` (default) or `findings`. Requires an explicit bulk scope. |
| `--concurrency <n>` | Max parallel validations in bulk runs. Default: `OPENSPEC_CONCURRENCY`, else 6. |
| `--no-interactive` | Never prompt: a missing or ambiguous name becomes an error. |
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |

**Output**

Bulk runs print one status line per item, followed by any findings, and end with totals:

```
✓ change/add-rate-limit
✓ spec/api
Totals: 2 passed, 0 failed (2 items)
```

With `--all` and a `lifecycle:` block in config.yaml, the run adds a `config/lifecycle` item. In `--json` it has `"id": "lifecycle"` and `"type": "config"`, and `summary.byType` gains a `config` entry. A failing block lists each problem and points at the command that explains it:

```
✓ change/add-rate-limit
✗ config/lifecycle
  ✗ [ERROR] lifecycle: lifecycle.triggers[1] sets 'policy', which is not supported yet. Remove it: triggers support 'mode' (suggest or auto) only.
Totals: 1 passed, 1 failed (2 items)
Details: openspec lifecycle actions
```

`--changes`, `--specs`, and single-item runs never check `lifecycle:`.

**Task checkbox findings**

Progress counts checkboxes and nothing else, so a task file written as plain bullets reads as zero tasks: `openspec list` and `openspec status` report no work, and `openspec archive` has nothing to flag as incomplete. Validate reports a `WARNING` on each tracked task file that lists work without a checkbox:

```text
⚠ [WARNING] tasks.md: This change counts as 0 tasks: no line in its tracked task files is a checkbox, so "openspec list" and "openspec status" report no work and "openspec archive" has nothing to flag as incomplete. Write each task as "- [ ] 1.1 Description".
```

The warning fires only when the change's whole tracked set holds no checkbox at all. One file of prose beside a real checklist is not reported, and a change mid-authoring keeps its progress the moment a single checkbox exists. `--strict` turns the warning into a failure. The line number is in the `--json` report.

Fenced blocks, HTML comments, YAML front matter and indented code are not scanned, so a pasted terminal sample is never mistaken for a task list.

**Archive merge findings**

For changes, validate runs archive's merge builder against the current main specs without writing files. It reports merge conflicts, such as a missing `MODIFIED` target or a conflicting `ADDED` requirement, as `INFO`:

```text
ℹ [INFO] api/spec.md: Archive would refuse this delta: api MODIFIED failed for header "### Requirement: Rate limiting" - not found
```

These findings appear even when validation passes, in both text and JSON output. `INFO` never changes the exit code, including under `--strict`: a missing target may belong to a sibling change that has not archived yet. Deltas already synced into the main specs follow archive's existing merge rules.

This check does not run archive's later merged-spec validation or retirement checks. A clean report does not guarantee that archive will succeed.

If the merge preflight cannot start, an `INFO` finding explains why. Existing validation findings and the exit code stay unchanged.

A failing item lists each issue and the fix:

```
Change 'add-rate-limit' has issues
✗ [ERROR] api/spec.md: ADDED "Rate limiting" must include at least one scenario
Next steps:
  - Ensure change has deltas in specs/: use headers ## ADDED/MODIFIED/REMOVED/RENAMED Requirements
  - Each requirement MUST include at least one #### Scenario: block
  - Debug parsed deltas: openspec show add-rate-limit --json --deltas-only
```

`--json` prints one report for the run:

```json
{
  "items": [
    {
      "id": "add-rate-limit",
      "type": "change",
      "valid": true,
      "issues": [],
      "durationMs": 2
    }
  ],
  "summary": {
    "totals": {
      "items": 1,
      "passed": 1,
      "failed": 0
    },
    "byType": {
      "change": {
        "items": 1,
        "passed": 1,
        "failed": 0
      }
    }
  },
  "version": "1.0",
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest"
  }
}
```

`issues` entries carry a `level` of `ERROR`, `WARNING`, or `INFO`.

**Exit codes**

- `0`: every validated item passed, including an empty bulk scope.
- `1`: an item failed, the report request is invalid, `openspec/config.yaml` cannot be read or is not valid YAML, or the run failed (for example an unknown name or no OpenSpec root). A config that cannot be read or parsed stops the run before any item is checked; with `--json` it is reported as a single `status` entry with the code `unreadable_config` or `unparseable_config`.

### Check a spec against shipped behavior

Give your agent the spec and the pull request or commit that may have changed the behavior. In your AI chat, ask for a report before any edits.

```text
Compare the scenarios in openspec/specs/practice-log/spec.md with the current code and tests.
Use PR #123 to see what changed. Show me any mismatch and the evidence for it.
Flag scenarios where you can't confirm what the code does.
```

- **The code changed as intended.** Ask your agent to update the affected requirements or scenarios in the main spec and validate the edited spec.
- **The spec still describes the intended behavior.** Ask your agent to fix the code and add or update a test for the scenario.

### --report full|findings

Selects the output for an explicit bulk validation scope:

- **`full`**: every item. This is the default. Explicit `--report full` keeps the existing output shape without adding report metadata.
- **`findings`**: only items with issues, including passing items with warnings or information. Every item is still validated. Totals, strict-mode behavior, and exit codes are unchanged.

```bash
openspec validate --all --report findings
openspec validate --archived --report findings --json
```

**Scopes**

| Flags | Findings `report.scope` |
|---|---|
| `--all` | `all` |
| `--changes` | `changes` |
| `--specs` | `specs` |
| `--changes --specs`, or `--all` with either flag | `all` |
| `--archived` | `archived` |

Both explicit report modes reject a positional item name, a missing bulk scope, or archive and active scopes combined.

#### Findings text output

**Human output**: stdout prints `Scope: <scope> (<count> items)`, then totals. With no issue-bearing items:

```text
Scope: all (2 items)
No item findings.
Totals: 2 passed, 0 failed (2 items)
```

Issue-bearing item labels, severity labels, paths, and messages print to stderr. Active-scope failures keep the `Details:` rerun hint after totals. The existing root banner and progress output may precede the report.

#### Findings JSON output

`--report findings --json` prints one document. This example has two clean items:

```json
{
  "report": {
    "kind": "validation-findings",
    "version": "1.0",
    "scope": "all",
    "returnedItems": 0,
    "totalItems": 2
  },
  "itemFindings": [],
  "summary": {
    "totals": { "items": 2, "passed": 2, "failed": 0 },
    "byType": {
      "change": { "items": 1, "passed": 1, "failed": 0 },
      "spec": { "items": 1, "passed": 1, "failed": 0 }
    }
  },
  "root": { "path": "/Users/you/projects/my-app", "source": "nearest" }
}
```

- **`report.kind` and `report.version`**: identify the `validation-findings` shape, version `1.0`. There is no top-level `version` or `items`.
- **`report.returnedItems` and `report.totalItems`**: count the returned records and all validated items, respectively.
- **`itemFindings`**: complete item records whose `issues` array is nonempty. Includes `ERROR`, `WARNING`, and `INFO` issues. Each record retains `id`, `type`, `valid`, `issues`, and `durationMs`. Archived items use `type: "change"`.
- **`summary`**: full-run totals and per-type counts, not counts of the returned subset. An empty scope has zero totals and exits 0.
- **`root`**: the same selected-root metadata as the full report.

**Record preservation**: returned items keep their full-report order and any additive fields on items or issues. Filtering does not rewrite messages or locations, including optional `line` and `column` fields.

**Command failures**: root-selection or item-discovery failures retain the existing `status` diagnostic and exit 1. They do not return a completed findings report or a successful empty report.

#### Invalid report requests

Both explicit report modes reject these requests before root selection or item discovery:

- An unsupported report value, including an empty string.
- A positional item name, even with a bulk flag.
- No explicit bulk scope.
- `--archived` combined with `--all`, `--changes`, or `--specs`.

In JSON mode, a rejected request exits 1 with only a single-element `status` array. It has no `root` or report payload:

```bash
openspec validate --all --report bogus --json
```

```json
{
  "status": [
    {
      "severity": "error",
      "code": "invalid_validation_report_request",
      "message": "Unknown validation report 'bogus'.",
      "fix": "Use --report full|findings with --all, --changes, --specs, or --archived, without an item name. Do not combine archived and active scopes."
    }
  ]
}
```

Human mode prints the error to stderr. A bare `--report` with no value is a Commander syntax error on stderr, including with `--json`; it does not use this diagnostic envelope.

#### Filter a full report externally

For a custom JSON view, filter the full report with `jq` or PowerShell. These script examples preserve the validation exit code and leave command-error documents intact.

In Bash with `jq`:

```bash
if validation_json=$(openspec validate --all --json); then
  validation_exit=0
else
  validation_exit=$?
fi
printf '%s\n' "$validation_json" |
  jq 'if has("items") then .items |= map(select(.issues | length > 0)) else . end'
exit "$validation_exit"
```

In PowerShell:

```powershell
$validationJson = openspec validate --all --json
$validationExit = $LASTEXITCODE
$validationReport = $validationJson | ConvertFrom-Json
if ($validationReport.PSObject.Properties.Name -contains 'items') {
  $validationReport.items = @($validationReport.items | Where-Object { $_.issues.Count -gt 0 })
}
$validationReport | ConvertTo-Json -Depth 100
exit $validationExit
```

These custom views keep the full report's keys but omit clean items. They are neither complete full-v1 reports nor the versioned `--report findings` shape.

## openspec archive

Moves a completed change to the archive and updates the main specs.

When working with an AI agent, use the [archive skill](skills.md#openspec-archive-change). The CLI applies fixed merge rules and can reject spec changes that the skill can reconcile in context.

**Maintenance mode:** We'll fix bugs in the deterministic merge implementation but don't plan to add new merge features. Existing CLI workflows remain supported. We intend to replace the merge implementation and will provide a migration path for scripts and CI before making breaking changes. See [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033).

```bash
openspec archive add-rate-limit -y                # archive one change, merge its deltas
openspec archive add-rate-limit -y --skip-specs   # archive without touching the specs
```

With no name, archive prompts you to pick a change. Outside an interactive terminal it exits 1 and prints the rerun command instead.

**Arguments**

| Argument | What it is |
|---|---|
| `change-name` | The change to archive, by folder name (`add-rate-limit`). |

**Options**

| Flag | Effect |
|---|---|
| `-y, --yes` | Confirm spec updates and skipped validation. Incomplete tasks still block the archive. |
| `--allow-incomplete-tasks` | Explicitly allow archiving with unchecked tracked tasks. Other confirmations still apply. |
| `--skip-specs` | Archive without touching the main specs (infrastructure, tooling, or doc-only changes). |
| `--no-validate` | Skip validation. Archive asks you to confirm first, and `-y` answers it. |
| `--json` | Print a structured result without prompting. Needs `--yes` to confirm spec updates or skipped validation. Non-blocking warnings appear in `archive.warnings`. |
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |

**Output**

A successful run reports task status, previews the spec updates, applies them, and names the archive folder:

```
Task status: ✓ Complete

Specs to update:
  api: update
Applying changes to openspec/specs/api/spec.md:
  + 1 added
Totals: + 1, ~ 0, - 0, → 0
Specs updated successfully.
Change 'add-rate-limit' archived as '2026-08-11-add-rate-limit'.
```

The change folder moves whole to `openspec/changes/archive/2026-08-11-add-rate-limit/`, today's date prefixed to its name. Each delta merges into its main spec: the ADDED requirement above was appended to `openspec/specs/api/spec.md`. Without `-y`, archive shows the preview and asks before updating. Declining still archives the change and leaves the specs alone.

With `--json --yes`:

```json
{
  "archive": {
    "change": "add-rate-limit",
    "archivedAs": "2026-08-11-add-rate-limit",
    "path": "/Users/you/projects/my-app/openspec/changes/archive/2026-08-11-add-rate-limit",
    "specsUpdated": true,
    "totals": {
      "added": 1,
      "modified": 0,
      "removed": 0,
      "renamed": 0
    }
  },
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest"
  }
}
```

Archive validates the change first and refuses one that fails:

```
Validation errors in change delta specs:
  ✗ ADDED "Rate limiting" must include at least one scenario

Validation failed. Please fix the errors before archiving.
To skip validation (not recommended), use --no-validate flag.
```

Incomplete tasks block `--yes` and `--json` runs with the diagnostic code
`archive_tasks_incomplete` before any main specs change or the change moves.
Interactive text runs without either flag ask whether to continue, defaulting
to No. Complete the tasks first. To intentionally archive a partial change,
explicitly pass the override:

```bash
openspec archive add-rate-limit --yes --allow-incomplete-tasks
```

```
Task status: 1/2 tasks
Warning: 1 incomplete task(s) found. Continuing due to --allow-incomplete-tasks flag.
```

With `--json`, a successful override records the same warning in
`archive.warnings`, alongside any spec-merge or metadata warnings. The
`warnings` field is omitted when there are no warnings.

**Exit codes**

- `0`: the change was archived, with or without spec updates.
- `1`: validation failed, the change name is unknown, incomplete tasks blocked the archive, or a required confirmation could not be obtained. JSON failures return `archive: null` and a `status` diagnostic.

## openspec new

Creates a new change directory.

```bash
openspec new change add-caching                                # metadata only
openspec new change add-search --goal "Users can search docs"  # record a goal
```

`new` has one subcommand, `new change <name>`. It creates `openspec/changes/<name>/` containing a single [`.openspec.yaml` metadata file](configuration/change-metadata.md):

```yaml
schema: spec-driven
created: 2026-08-11
```

In a project that links [presets](../customize/presets.md), the file has `preset` in place of `schema`.

Artifacts (proposal, specs, design, tasks) aren't scaffolded here. You write them later, and `openspec status` tells you which one is next.

**Arguments**

| Argument | What it is |
|---|---|
| `name` | Folder name for the change (`add-caching`). |

**Options**

| Flag | Effect |
|---|---|
| `--description <text>` | Also create a `README.md` in the change directory with this text. |
| `--goal <text>` | Store a `goal:` line in `.openspec.yaml`. |
| `--preset <name>` | [Preset](../customize/presets.md) for the change. Default: the first one linked in `openspec/config.yaml`. |
| `--schema <name>` | Workflow schema for the change, with no preset. Default: `spec-driven`, the only schema that ships. Can't be combined with `--preset`. |
| `--json` | Print the created change as JSON instead of text. |
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |

**Output**

```
Created change 'add-caching' at openspec/changes/add-caching/
Schema: spec-driven
Next: openspec status --change add-caching
```

If the change uses a preset, a `Preset:` line follows `Schema:`, and the JSON below has a `preset` field in `change`.

When no `openspec/` directory was found, `new change` creates one where you are and says so:

```
Created change 'add-caching' at openspec/changes/add-caching/
Schema: spec-driven
Next: openspec status --change add-caching

Note: no OpenSpec root was found here, so one was created at openspec/.
Run `openspec init` to finish setting this project up, or delete that directory if you meant a different project.
```

The notice goes to stdout with the rest of the human output, and never appears with `--json`.

With `--json`, in a project that already has `openspec/`:

```json
{
  "change": {
    "id": "add-caching",
    "path": "/Users/you/projects/my-app/openspec/changes/add-caching",
    "metadataPath": "/Users/you/projects/my-app/openspec/changes/add-caching/.openspec.yaml",
    "schema": "spec-driven"
  },
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest"
  }
}
```

When no `openspec/` directory was found and `new change` created one, the JSON has the same shape. `root.path` is the directory you ran it from, and `root.source` reads `implicit`:

```json
"root": {
  "path": "/Users/you/projects/my-app",
  "source": "implicit"
}
```

**Exit codes**

- `0`: change created.
- `1`: the change already exists, the schema is unknown, the preset isn't linked, or `--preset` and `--schema` were combined.

## openspec status

Reports artifact completion status for one change or every active change.

```bash
openspec status --change add-rate-limit          # checklist view
openspec status --change add-rate-limit --json   # structured report
openspec status --all                            # every active change
openspec status --all --json                     # one batch report
```

When active changes exist, use exactly one of `--change` or `--all`. Without either, status exits 1 and lists the available changes, even when only one exists:

```text
✖ Error: Missing required option --change (or --all for every active change). Available changes:
  add-rate-limit
```

When the project has no active changes, status prints `No active changes. Create one with: openspec new change <name>` and exits 0 even without either flag. With `--all --json`, the same empty state is `{ "changes": [], "message": "No active changes.", "root": ... }`.

**Options**

| Flag | Effect |
|---|---|
| `--change <id>` | The change to report on, by folder name. |
| `--all` | Report every active change, sorted by name. Can't be combined with `--change`. |
| `--schema <name>` | Override the change's schema. An unknown name is an error. |
| `--json` | Print a structured report instead of text. |
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |

**Output**

A checklist of the schema's artifacts: `[x]` done, `[ ]` ready to write, `[-]` blocked until the artifacts it depends on exist.

```
Change: add-rate-limit
Schema: spec-driven
Change root: /Users/you/projects/my-app/openspec/changes/add-rate-limit
Progress: 2/4 artifacts complete

[x] proposal
[x] specs
[ ] design
[-] tasks (blocked by: design)

Next: openspec instructions design --change "add-rate-limit" --json
```

If the change uses a [preset](../customize/presets.md), a `Preset:` line follows `Schema:`, and the JSON has a `preset` field.

The `Next:` line names the one command that moves the change forward, so `openspec status` is enough to pick a change back up in a fresh session. It names the next ready artifact while planning is unfinished, and `openspec instructions apply` once every planning artifact exists:

```
[x] proposal
[x] specs
[x] design
[x] tasks

All planning artifacts complete!
Next: openspec instructions apply --change "add-rate-limit" --json
```

It carries `--store <id>` whenever the resolved root is a store, and names the same command as the JSON `nextSteps` sentence.

`--json` adds per-artifact dependencies, resolved file paths, and a suggested next step. Trimmed:

```json
{
  "changeName": "add-rate-limit",
  "schemaName": "spec-driven",
  "isComplete": false,
  "nextSteps": [
    "Run openspec instructions design --change \"add-rate-limit\" --json before writing that artifact."
  ],
  "artifacts": [
    {
      "id": "proposal",
      "outputPath": "proposal.md",
      "status": "done",
      "requires": []
    },
    {
      "id": "design",
      "outputPath": "design.md",
      "status": "ready",
      "requires": [
        "proposal"
      ]
    },
    {
      "id": "tasks",
      "outputPath": "tasks.md",
      "status": "blocked",
      "requires": [
        "specs",
        "design"
      ],
      "missingDeps": [
        "design"
      ]
    }
  ]
}
```

With `--all --json`, `changes` contains the same status object for each change, without a per-change `root`. The selected root appears once on the envelope. This example trims the per-change status fields shown above:

```json
{
  "changes": [
    {
      "changeName": "add-rate-limit",
      "schemaName": "spec-driven",
      "artifacts": []
    }
  ],
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest"
  }
}
```

If one change can't load, the batch continues. Its entry contains `changeName` and a `status` diagnostic while the other entries remain available. The command exits 1, including in JSON mode, so CI doesn't accept an incomplete report as successful. JSON output remains one parseable document.

**Exit codes**

- `0`: every requested status printed; an empty `--all` report also exits 0.
- `1`: a requested change failed to load, `--change` or `--all` is missing, the two flags were combined, the change doesn't exist, or the schema override is unknown.

## openspec instructions

Prints instructions for creating an artifact or a change, applying, or archiving. Your agent runs this during the workflow to fetch the instruction text for its next step.

```bash
openspec instructions create                             # inputs for creating a new change
openspec instructions proposal --change add-rate-limit   # how to write one artifact
openspec instructions apply --change add-rate-limit      # how to implement the change
openspec instructions archive --change add-rate-limit    # inputs for archiving
```

**Arguments**

| Argument | What it is |
|---|---|
| `artifact` | An artifact id from the schema (`proposal`, `specs`, `design`, `tasks` in `spec-driven`), or the reserved words `create`, `apply`, and `archive`. With `--change`, `create` reads a schema artifact named `create` instead. |

**Options**

| Flag | Effect |
|---|---|
| `--change <id>` | The change to generate instructions for. Required, except for `create`. |
| `--schema <name>` | Override the change's schema. With `create`, use no preset. |
| `--preset <name>` | Only for `create`: the [preset](../customize/presets.md) the change will use. Default: the first one linked in `openspec/config.yaml`. Can't be combined with `--schema`. |
| `--json` | Print a structured object instead of text. |
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |

**Output**

The artifact form prints one instruction block: the task, the file to write, how to write it, the artifact's template, and what completing it unlocks.

```
<artifact id="proposal" change="add-rate-limit" schema="spec-driven">

<task>
Create the proposal artifact for change "add-rate-limit".
Initial proposal document outlining the change
</task>

<output>
Write to: /Users/you/projects/my-app/openspec/changes/add-rate-limit/proposal.md
</output>

<instruction>
Create the proposal document that establishes WHY this change is needed.
...
```

`apply` prints context files, task progress, and the working instruction:

```
## Apply: add-rate-limit
Schema: spec-driven

### Context Files
- proposal: /Users/you/projects/my-app/openspec/changes/add-rate-limit/proposal.md
- specs: /Users/you/projects/my-app/openspec/changes/add-rate-limit/specs/api/spec.md
- tasks: /Users/you/projects/my-app/openspec/changes/add-rate-limit/tasks.md

### Progress
1/3 complete

### Tasks
- [x] 1.1 Add rate limit middleware
- [ ] 1.2 Return 429 with Retry-After header
- [ ] 1.3 Add tests for burst traffic

### Instruction
Read context files, work through pending tasks, mark complete as you go.
Pause if you hit blockers or need clarification.

No project context or operation guidance configured.
```

If the change uses a [preset](../customize/presets.md), each form includes the preset's settings. It also prints a `Preset:` line, and its JSON has a `preset` field.

When required artifacts are missing, `apply` reports `### ⚠️ Blocked` and names them instead. `archive` prints the change name plus any project context and operation guidance from config. With none configured it says so and nothing more.

With `--json`, each form returns one object. The artifact form starts:

```json
{
  "changeName": "add-rate-limit",
  "artifactId": "proposal",
  "schemaName": "spec-driven",
  "changeDir": "/Users/you/projects/my-app/openspec/changes/add-rate-limit",
  ...
```

and continues with `outputPath`, `existingOutputPaths`, the full `instruction` and `template` strings, `dependencies`, `unlocks`, and `root`. The `apply` form carries `contextFiles`, `progress`, `trackingFiles`, `tasks` (deprecated), `taskTrackingConfigured`, `state` (`blocked`, `ready`, `all_done`), and `instruction`.

`create` needs no change. It prints the project context, and with `--json` returns `context` (when there is any), `root`, and the lifecycle fields below. With no OpenSpec root it exits 1 and the JSON carries `"root": null` with a `status` diagnostic.

`trackingFiles` lists the absolute path of every file that holds the change's tasks. Read and tick the tasks there, and take the counts from `progress` (`total`, `complete`, `remaining`). The list is empty when the schema tracks no tasks or no tracked file exists yet.

```json
"progress": { "total": 3, "complete": 1, "remaining": 2 },
"trackingFiles": [
  "/Users/you/projects/my-app/openspec/changes/add-rate-limit/tasks.md"
]
```

`tasks` is deprecated. It stays available until the next major version ([#2487](https://github.com/Fission-AI/OpenSpec/issues/2487)); use `trackingFiles` and `progress` instead.

Each `tasks` entry carries `id`, `description`, `done`, `sourcePath`, and `line`. `sourcePath` is the absolute path to the tracked file that supplied the task. `line` is the task checkbox's one-based line number in that file. `description` is the task's full text: a task wrapped onto several lines comes back as one line, with a trailing `\` line break removed.

`taskTrackingConfigured` is always a boolean: `true` when the schema sets a non-null [`apply.tracks`](schemas/schema-yaml.md#tracks), even if no file matches, and `false` otherwise. If a matched tracking file cannot be read, `unavailableTrackingFiles` contains its absolute `path` and error `reason`, and the file is still listed in `trackingFiles`. `unavailableTrackingFiles` is omitted when every matched file is readable. Readable files still contribute to `tasks` and `progress`, but `state` cannot be `all_done` until every matched file is read.

**Lifecycle fields**

`create`, `apply`, and `archive` add an optional `lifecycle` field when [lifecycle actions](../customize/lifecycle-actions.md) are configured for that step's hooks:

| Field | What it holds |
|---|---|
| `before` | Actions for `change.<step>.before`, in trigger order. |
| `completed` | Actions for `change.<step>.completed`, in trigger order. |
| `handling` | Instructions for the agent: when to run each action and how to respect its mode. The wording can change between releases. |

Each action carries `id`, `mode`, `title`, `instructions`, and `description` when set. A checkpoint with no actions is omitted, and `lifecycle` is omitted when no trigger matches.

```json
"lifecycle": {
  "before": [
    {
      "id": "check-requirements",
      "mode": "suggest",
      "title": "Check linked requirements before implementation",
      "description": "Flag missing or conflicting requirements from the linked issue.",
      "instructions": "Read the change's planning artifacts and its linked issue.\n..."
    }
  ],
  "handling": "..."
}
```

When the `lifecycle:` block is invalid, the output carries `lifecycleError` instead, with `message`, `issues` (one string per problem), and `fix`. The rest of the output is unchanged and the command still exits 0. Text output prints the same information under `### Lifecycle Actions` or `### Lifecycle Config Error`.

**How built-in workflows use these fields**

- Create hooks apply across all five creator workflows: New, Propose, Fast-forward, confirmed Explore capture, and Onboard. Failed creation skips completion, and resuming an existing change does not replay Create actions.
- Blocked Apply skips both checkpoints. Paused Apply skips completion. An already-completed Apply runs only completion again.
- Archive cancellation or a preflight collision skips both checkpoints. Bulk Archive handles each change separately. Completion follows a successful move, even without spec sync.
- An initial Archive or Bulk Archive instructions-read failure can continue without actions, but a returned `lifecycleError` stops relevant writes.
- Built-in workflows use the initial operation's action list.

**Exit codes**

- `0`: instructions printed.
- `1`: unknown artifact, unknown change, unknown schema, a preset that isn't linked, or missing `--change`. Each error lists the valid values. `create` exits 1 when no OpenSpec root is found.

## openspec lifecycle

Inspects the [lifecycle actions](../customize/lifecycle-actions.md) configured under `lifecycle:` in `openspec/config.yaml`. It has one subcommand.

### openspec lifecycle actions

Lists the configured actions by hook. It runs nothing and launches no agent.

```bash
openspec lifecycle actions                                    # every hook with a trigger
openspec lifecycle actions --at change.apply.before           # one hook, with instructions
openspec lifecycle actions --at change.apply.before --json    # one hook, for skills and scripts
```

**Options**

| Flag | Effect |
|---|---|
| `--at <hook>` | Show the actions for one hook, in trigger order, with their instructions. Takes a built-in hook or a `custom.` hook. |
| `--json` | Print a structured object instead of text. |
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |

**Output**

Without `--at`, each hook that has a trigger, in the order its first trigger appears, with its actions numbered in trigger order:

```text
Lifecycle actions (/Users/you/projects/my-app)

change.apply.before
  1. check-requirements (suggest): Check linked requirements before implementation
     Flag missing or conflicting requirements from the linked issue.

Show one hook with its instructions: openspec lifecycle actions --at <hook>
```

With nothing configured it prints `No lifecycle actions are configured.` and exits 0. With `--json` it returns `root` and `hooks`, a list of `{ hook, actions }`.

With `--at`, the text form adds each action's instructions as `|` lines. A valid hook with no triggers prints `No lifecycle actions are configured for <hook>.` The JSON form returns `hook`, `root`, and `actions`:

```json
{
  "hook": "change.apply.before",
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest"
  },
  "actions": [
    {
      "id": "check-requirements",
      "mode": "suggest",
      "title": "Check linked requirements before implementation",
      "description": "Flag missing or conflicting requirements from the linked issue.",
      "instructions": "Read the change's planning artifacts and its linked issue.\n..."
    }
  ]
}
```

In a project that links [presets](../customize/presets.md), each preset's actions follow the project's, under a `Preset:` line:

```text
Preset: strict-tdd

change.apply.completed
  1. verify-tests (auto): Run the whole test suite
```

With `--json`, a `presets` list holds each preset's `name` and its `hooks`, or its `actions` with `--at`. A preset whose actions can't be used has an `error` instead, and the command still exits 0.

`actions` is `[]` for a valid hook with no triggers. An action with no `title` returns its id as the title.

An invalid hook name or an invalid `lifecycle:` block prints each problem and a fix:

```text
Error: lifecycle.triggers[1] sets 'policy', which is not supported yet. Remove it: triggers support 'mode' (suggest or auto) only.
Fix: Fix lifecycle: in /Users/you/projects/my-app/openspec/config.yaml, then check it with openspec lifecycle actions.
```

With `--json`, failures return a `status` list instead of `actions`. Each entry has a `code`. Hook errors use `invalid_lifecycle_hook`, and config errors use `invalid_lifecycle_config`. Root-selection errors use their own codes, such as `no_root_with_registered_stores` when no local root exists and registered stores are present.

**Exit codes**

- `0`: actions listed, including an empty list.
- `1`: an invalid hook name, an invalid `lifecycle:` block, or a root-selection error.

## openspec templates

Prints the resolved template paths for a schema's artifacts.

```bash
openspec templates          # default schema: spec-driven
openspec templates --json   # map of artifact ids to paths
```

**Options**

| Flag | Effect |
|---|---|
| `--schema <name>` | Schema to resolve. Default: `spec-driven`. |
| `--json` | Print a JSON map of artifact ids to template paths. |

**Output**

```
Schema: spec-driven
Source: package

proposal:
  /usr/local/lib/node_modules/@fission-ai/openspec/schemas/spec-driven/templates/proposal.md
specs:
  /usr/local/lib/node_modules/@fission-ai/openspec/schemas/spec-driven/templates/spec.md
design:
  /usr/local/lib/node_modules/@fission-ai/openspec/schemas/spec-driven/templates/design.md
tasks:
  /usr/local/lib/node_modules/@fission-ai/openspec/schemas/spec-driven/templates/tasks.md
```

`Source` names where the schema resolved from: `project` (`openspec/schemas/` in your project), `user` (a global override), or `package` (built into the CLI). Project wins over user, user over package.

```json
{
  "proposal": {
    "path": "/usr/local/lib/node_modules/@fission-ai/openspec/schemas/spec-driven/templates/proposal.md",
    "source": "package"
  },
  "specs": {
    "path": "/usr/local/lib/node_modules/@fission-ai/openspec/schemas/spec-driven/templates/spec.md",
    "source": "package"
  },
  "design": {
    "path": "/usr/local/lib/node_modules/@fission-ai/openspec/schemas/spec-driven/templates/design.md",
    "source": "package"
  },
  "tasks": {
    "path": "/usr/local/lib/node_modules/@fission-ai/openspec/schemas/spec-driven/templates/tasks.md",
    "source": "package"
  }
}
```

**Exit codes**

- `0`: paths printed.
- `1`: unknown schema. The error lists available schemas.

## openspec schemas

Lists available workflow schemas.

```bash
openspec schemas          # names, descriptions, artifact order
openspec schemas --json   # machine-readable, for agent use
```

**Options**

| Flag | Effect |
|---|---|
| `--json` | Output as JSON (for agent use). |

**Output**

```
Available schemas:

  spec-driven
    Default OpenSpec workflow - proposal → specs → design → tasks
    Artifacts: proposal → specs → design → tasks
```

Schemas from your project are labeled `(project)`, and global overrides are labeled `(user override)`.

```json
[
  {
    "name": "spec-driven",
    "description": "Default OpenSpec workflow - proposal → specs → design → tasks",
    "artifacts": [
      "proposal",
      "specs",
      "design",
      "tasks"
    ],
    "source": "package"
  }
]
```

**Exit codes**

- `0`: schemas listed.
- `1`: the schema list couldn't be read.

## openspec schema

Inspects, forks, or creates a schema (experimental). Every subcommand first prints `Note: Schema commands are experimental and may change.` on stderr.

```bash
openspec schema which spec-driven          # where a schema resolves from
openspec schema fork spec-driven my-flow   # copy a schema into the project
openspec schema init my-schema             # create a schema from scratch
```

| Subcommand | What it does |
|---|---|
| `which` | Show where a schema resolves from. |
| `validate` | Check a schema's structure and templates. |
| `fork` | Copy an existing schema into the project for customization. |
| `init` | Create a new project-local schema. |

Schemas resolve from three locations. The first match wins:

| Source | Location |
|---|---|
| `project` | `openspec/schemas/` in the current project. |
| `user` | `~/.local/share/openspec/schemas/` (`XDG_DATA_HOME` and Windows `%LOCALAPPDATA%` respected). |
| `package` | The schemas shipped with the CLI. `spec-driven` lives here. |

### openspec schema which

Shows which copy of a schema the CLI will use.

```bash
openspec schema which spec-driven
openspec schema which --all        # every schema, grouped by source
```

**Arguments**

| Argument | What it is |
|---|---|
| `name` | The schema to look up. Required unless `--all` is set. Without either, which exits 1. |

**Options**

| Flag | Effect |
|---|---|
| `--all` | List every schema with its resolution source. |
| `--json` | Print the resolution as JSON. |

**Output**

```
Schema: spec-driven
Source: package
Path: /usr/local/lib/node_modules/@fission-ai/openspec/schemas/spec-driven
```

When a higher-priority copy hides another, a `Shadows:` section lists the hidden copies. With `--json`:

```json
{
  "name": "my-flow",
  "source": "project",
  "path": "/Users/you/projects/my-app/openspec/schemas/my-flow",
  "shadows": []
}
```

An unknown name exits 1 and lists the available schemas.

### openspec schema validate

Checks a schema's structure and templates.

```bash
openspec schema validate spec-driven   # one schema, from any source
openspec schema validate               # every project-local schema
```

It verifies that `schema.yaml` exists and parses, that the structure matches the schema format, that every artifact's template file exists inside the schema's `templates/` directory, and that the dependency graph has no cycles or unknown references, including in `apply.requires`. An `apply.tracks` value that isn't exactly equal to some artifact's `generates` value prints a `warning:` line but does not fail validation, because OpenSpec then can't tell which artifact's progress that file belongs to.

**Options**

| Flag | Effect |
|---|---|
| `--json` | Print a structured report instead of text. |
| `--verbose` | Print each validation step. |

**Output**

```
✓ Schema 'spec-driven' is valid
```

With no name, each project schema gets one line under a `Validation Results:` header. A failing schema lists its issues and the run exits 1:

```
✗ Schema 'my-schema' has errors:
  error: Template file 'tasks.md' not found for artifact 'tasks'
```

### openspec schema fork

Copies an existing schema into the project so you can customize it.

```bash
openspec schema fork spec-driven my-flow
```

**Arguments**

| Argument | What it is |
|---|---|
| `source` | The schema to copy, from any source location. |
| `name` | Name for the copy. Kebab-case (`my-workflow`). Default: `<source>-custom`. |

**Options**

| Flag | Effect |
|---|---|
| `--force` | Overwrite an existing destination schema. |
| `--json` | Print the result as JSON. |

**Output**

```
✔ Forked 'spec-driven' to 'my-flow'

Source: /usr/local/lib/node_modules/@fission-ai/openspec/schemas/spec-driven (package)
Destination: /Users/you/projects/my-app/openspec/schemas/my-flow
```

The fork lands in `openspec/schemas/`, and the `name:` field in its `schema.yaml` is rewritten to the new name:

```
openspec/schemas/my-flow/
├── schema.yaml
└── templates/
    ├── design.md
    ├── proposal.md
    ├── spec.md
    └── tasks.md
```

An existing destination is an error unless you pass `--force`. A fork that keeps the source's name shadows the original.

### openspec schema init

Creates a new project-local schema with starter templates.

```bash
openspec schema init my-schema --description "Lightweight flow" --artifacts proposal,tasks
```

With no `--description` and no `--artifacts` in an interactive terminal, init prompts for a description, an artifact checklist, and whether to make the schema the project default. Outside a terminal it uses the defaults below.

**Arguments**

| Argument | What it is |
|---|---|
| `name` | Name for the new schema. Kebab-case (`my-workflow`). |

**Options**

| Flag | Effect |
|---|---|
| `--description <text>` | Schema description. Default: `Custom workflow schema for <name>`. |
| `--artifacts <list>` | Comma-separated artifact IDs from `proposal`, `specs`, `design`, `tasks`. Default: all four. |
| `--default` | Writes `schema: <name>` to the existing `openspec/config.yaml` or `openspec/config.yml`. Creates `openspec/config.yaml` if neither exists. New changes use this schema. |
| `--no-default` | Skip the prompt about the default. |
| `--force` | Overwrite an existing schema with the same name. |
| `--json` | Print the result as JSON. |

Schema creation and the `--default` config update are one operation. If OpenSpec cannot validate or write the config, it leaves both the config and any existing schema unchanged.

**Output**

```
✔ Created schema 'my-schema'

Schema created at: /Users/you/projects/my-app/openspec/schemas/my-schema

Artifacts: proposal, tasks
```

The layout on disk:

```
openspec/schemas/my-schema/
├── schema.yaml
└── templates/
    ├── proposal.md
    └── tasks.md
```

`schema.yaml` wires the selected artifacts with their dependencies. When `tasks` is included it also gets an `apply` phase that tracks `tasks.md`. Use the schema with `openspec new --schema my-schema`.

## openspec preset

Links [presets](../customize/presets.md) to a project.

```bash
openspec preset add strict-tdd https://github.com/acme/openspec-presets   # link a preset
openspec preset update                                                    # move to the latest version
openspec preset extract strict-tdd ../openspec-presets                    # make a preset from your project
```

| Subcommand | What it does |
|---|---|
| `add <preset...> <repo-or-path>` | Link presets from a repo or a local folder. |
| `update [repo]` | Move linked presets to the latest commit of their repos. |
| `extract <preset> <path>` | Move a project's setup into a new preset. |

In a repo that selects a store with `store:`, these commands change the store's config.

### openspec preset add

Links presets in `openspec/config.yaml`.

```bash
openspec preset add strict-tdd lightweight-tdd https://github.com/acme/openspec-presets
```

**Arguments**

| Argument | What it is |
|---|---|
| `preset` | The name of a preset. Give one or more. |
| `repo-or-path` | The preset collection: the URL of a git repo, or the path of a folder on your machine. |

A repo is linked at the latest commit on its default branch. If the project already links that repo, its commit stays the same. To link a preset that's newer than that commit, run [`openspec preset update`](#openspec-preset-update) first.

A folder is linked by the kind of path you give. A relative path is saved as the folder's path from the folder that holds `config.yaml`, and an absolute path is saved as it is.

If a preset is already linked from a local folder, adding it from a repo replaces that link. Otherwise, linking a second preset with the same name is an error.

**Output**

```
Linked strict-tdd, lightweight-tdd from https://github.com/acme/openspec-presets at 3f9c2e1a7b5d4c0e9f8a1b2c3d4e5f6a7b8c9d0e.
New changes now use the preset strict-tdd instead of the schema spec-driven.
```

**Exit codes**

- `0`: the presets are linked.
- `1`: a preset couldn't be downloaded or used, or its name is taken. `config.yaml` is unchanged.

### openspec preset update

Moves linked presets to the latest commit on their repo's default branch.

```bash
openspec preset update                                          # every linked repo
openspec preset update https://github.com/acme/openspec-presets # one repo
```

Presets linked from a local folder stay as they are. [`openspec update`](#openspec-update) doesn't update presets.

**Output**

What changed in the linked presets and their schemas, in Markdown. The heading names only the presets that changed:

````
Updated https://github.com/acme/openspec-presets
from 3f9c2e1a7b5d4c0e9f8a1b2c3d4e5f6a7b8c9d0e
to b7d1f0c25e8a4936d0c1b2a3f4e5d6c7b8a90123

Changes to strict-tdd:

```diff
diff --git old/presets/strict-tdd.yaml new/presets/strict-tdd.yaml
index 0b9d9f4..0f1c7aa 100644
--- old/presets/strict-tdd.yaml
+++ new/presets/strict-tdd.yaml
@@ -2,4 +2,4 @@ schema: spec-driven
 
 rules:
   tasks:
-    - Write a failing test first
+    - Write a failing test before each implementation task
```
````

**Exit codes**

- `0`: the presets are up to date.
- `1`: a repo couldn't be reached, or its latest version of a preset can't be used. `config.yaml` is unchanged.

### openspec preset extract

Moves a project's setup into a new preset, and links the preset.

```bash
openspec preset extract strict-tdd ../openspec-presets
```

**Arguments**

| Argument | What it is |
|---|---|
| `preset` | A name for the preset, in kebab-case. |
| `path` | The preset collection's folder. OpenSpec creates it if it doesn't exist. |

| Part of the setup | What happens |
|---|---|
| `rules`, `operations`, `lifecycle` | Moved to the preset. |
| The default schema | Moved to the preset collection if it's in `openspec/schemas/`, or copied if it's in your machine-wide folder. |
| `context`, other schemas | Stay in the project. |
| Changes in progress | Those that use the default schema switch to the preset. |

**Output**

```
Created the preset strict-tdd: /Users/you/openspec-presets/presets/strict-tdd.yaml
Changes that now use it: add-login

The preset is linked by its path, which works only on this machine. Once you push /Users/you/openspec-presets to a git repo, link it from there:
  openspec preset add strict-tdd <repo>
```

Changes that don't switch lose the moved settings. OpenSpec lists them in a warning.

**Exit codes**

- `0`: the preset is created and linked.
- `1`: the preset's name or schema is taken, or the project's config isn't valid. Nothing is changed.

## openspec store

Creates and manages stores: standalone OpenSpec repos registered on your machine.

```bash
openspec store setup team-context --path ~/openspec/team-context   # create and register
openspec store register ~/stores/design-system                     # register an existing checkout
openspec store list                                                # see what's registered
```

Registrations live in a per-machine registry: `~/.local/share/openspec/stores/registry.yaml`, or `$XDG_DATA_HOME/openspec/stores/registry.yaml` when `XDG_DATA_HOME` is set. Every subcommand takes `--json` to print a structured report instead of text. Running `openspec store` with a missing or unknown subcommand exits 1 and lists the subcommands.

| Subcommand | What it does |
|---|---|
| `setup [id]` | Create a store folder and register it. |
| `register [path]` | Register an existing store folder. |
| `unregister <id>` | Forget the registration. The folder stays on disk. |
| `bind <path>` | Bind a store checkout to this project. |
| `unbind` | Unbind the store checkout without deleting files. |
| `remove <id>` | Forget the registration and delete the folder. |
| `list` (alias `ls`) | List registered stores. |
| `doctor [id]` | Check registration, metadata, and Git state for registered stores. |

### openspec store setup

Creates a store folder and registers it.

```bash
openspec store setup team-context --path ~/openspec/team-context
```

In an interactive terminal, setup prompts for a missing name and location and confirms before creating anything. Outside one, a missing name or `--path` exits 1 with the flag to pass. Rerunning setup for a registered store reports `Registry: already registered`.

Setup exits 1 with `store_setup_inside_git_repo` when `--path` is inside another Git repository, because initializing the store there would nest one repository in another. `--no-init-git` creates no repository, so it skips that check. Use it to keep a store at `~/openspec/<id>` when your home directory is itself a Git repository, such as a dotfiles repo.

**Arguments**

| Argument | What it is |
|---|---|
| `id` | The store name. It becomes the id you pass to `--store`. |

**Options**

| Flag | Effect |
|---|---|
| `--path <path>` | Folder where the store should live (`~` expands). |
| `--init-git` | Initialize a Git repository with an initial commit. Default. |
| `--no-init-git` | Skip every Git action: no init, no initial commit. |
| `--remote <url>` | Canonical clone source recorded in `store.yaml`. |

**Output**

```
Store ready: team-context
Location: /Users/you/stores/team-context
OpenSpec root: ready
Registry: registered

Next: run normal OpenSpec commands against this store, for example:
  openspec new change <change-id> --store team-context
Share this store by committing and pushing it like any Git repo.
```

`--json` reports what was created and where it was registered:

```json
{
  "store": {
    "id": "design-system",
    "root": "/Users/you/stores/design-system",
    "metadata_path": "/Users/you/stores/design-system/.openspec-store/store.yaml"
  },
  "registry": {
    "path": "/Users/you/.local/share/openspec/stores/registry.yaml",
    "registered": true,
    "already_registered": false
  },
  "git": {
    "is_repository": true,
    "initialized": true,
    "committed": true
  },
  "created_files": [
    "openspec/",
    "openspec/specs/",
    "openspec/changes/",
    "openspec/changes/archive/",
    "openspec/config.yaml",
    "openspec/specs/.gitkeep",
    "openspec/changes/archive/.gitkeep",
    ".openspec-store/store.yaml"
  ],
  "status": []
}
```

### openspec store register

Registers an existing store folder, for example a teammate's store you cloned.

```bash
openspec store register ~/stores/design-system
```

The folder must contain a healthy `openspec/` root. With `.openspec-store/store.yaml` present, register reuses the recorded id. Without it, register asks before creating that metadata. Outside an interactive terminal, pass `--yes` instead. A machine can register one checkout per store id. A second path under the same id, or the same path under a second id, exits 1.

**Arguments**

| Argument | What it is |
|---|---|
| `path` | The store folder to register (`~` expands). Required. |

**Options**

| Flag | Effect |
|---|---|
| `--id <id>` | Store id. Defaults to metadata or folder name. |
| `--yes` | Confirm creating store identity metadata for a healthy OpenSpec root. |

**Output**

```
Store registered: design-system
Location: /Users/you/stores/design-system
OpenSpec root: ready
Registry: registered
```

`--json` prints the same document shape as `store setup --json`.

### openspec store unregister

Forgets the registration. The folder stays on disk.

```bash
openspec store unregister design-system
```

```
Unregistered store: design-system
Files kept at: /Users/you/stores/design-system
```

### openspec store bind

Records the store checkout this project directory uses.

```bash
openspec store bind openspec/.local/team-plans
```

The project's `openspec/config.yaml` must declare the store with [`checkout: dedicated`](configuration/config-yaml.md#store). Run it from the project root or any subfolder.

**Arguments**

| Argument | Meaning |
|---|---|
| `path` | A checkout of the declared store. A relative path resolves from the current directory. |

**Options**

| Flag | Effect |
|---|---|
| `--json` | Print the result as JSON. |

The binding is stored locally in `openspec/.local/store-checkout.yaml`.

**Output**

```
Bound store 'team-plans' for /Users/you/work/web-app to /Users/you/work/web-app/openspec/.local/team-plans
Binding file: /Users/you/work/web-app/openspec/.local/store-checkout.yaml
```

```json
{
  "store": "team-plans",
  "project": "/Users/you/work/web-app",
  "path": "/Users/you/work/web-app/openspec/.local/team-plans",
  "binding": "/Users/you/work/web-app/openspec/.local/store-checkout.yaml",
  "changed": true,
  "status": []
}
```

Binding the same path again exits 0 with `"changed": false`.

**Failures**

Each failure exits 1 and writes no binding.

| Code | Cause |
|---|---|
| `store_bind_no_project` | No `openspec/` project above the current directory. |
| `store_bind_not_dedicated` | The project doesn't declare a store with `checkout: dedicated`. |
| `store_bind_not_a_pointer_project` | The project has its own `specs/` or `changes/` folders. |
| `store_bind_not_a_checkout` | `path` doesn't exist, or isn't a healthy OpenSpec root whose `.openspec-store/store.yaml` names the declared store. |
| `store_bind_registered_checkout` | `path` is the registered checkout of the store. |
| `store_bind_already_bound` | The project already has a binding to another path, or one that can't be read. Run `openspec store unbind` first. |
| `store_checkout_project_mismatch` | The command ran in a Git checkout nested inside the project. |

### openspec store unbind

Unbinds the store checkout from this project without deleting any files.

```bash
openspec store unbind
```

**Options**

| Flag | Effect |
|---|---|
| `--json` | Print the result as JSON. |

**Output**

```
Removed the store checkout binding for /Users/you/work/web-app. The checkout at /Users/you/work/web-app/openspec/.local/team-plans was not deleted.
```

```json
{
  "project": "/Users/you/work/web-app",
  "path": "/Users/you/work/web-app/openspec/.local/team-plans",
  "removed": true,
  "status": []
}
```

With no binding, it exits 0 and prints `No store checkout binding for <project>.`

### openspec store remove

Forgets the registration and deletes the folder.

```bash
openspec store remove design-system --yes
```

Interactively, remove asks before deleting. With `--json` or outside an interactive terminal, deletion requires `--yes`:

```
Error: Pass --yes to delete store files non-interactively.
Fix: openspec store remove design-system --yes
```

Remove exits 1 and deletes nothing when the folder lacks matching store metadata, or when it contains another registered store (for example a store vendored as a Git submodule). In that case the error is `store_remove_contains_registered_store`: run `openspec store unregister <nested-id>` first, or `openspec store unregister <id>` to forget the store without deleting files.

**Options**

| Flag | Effect |
|---|---|
| `--yes` | Confirm local store folder deletion. |

**Output**

```
Removed store: design-system
Deleted: /Users/you/stores/design-system
```

### openspec store list

Lists registered stores. `ls` is an alias.

```bash
openspec store list
```

```
OpenSpec stores (2)

ID              Location
design-system   /Users/you/stores/design-system
team-context    /Users/you/stores/team-context
```

With nothing registered, list prints `No stores registered.` and the setup and register commands to run next.

### openspec store doctor

Checks registration, metadata, and Git state for registered stores.

```bash
openspec store doctor                # every registered store
openspec store doctor team-context  # one store
```

**Output**

```
Store doctor

team-context
  Location: /Users/you/stores/team-context
  OpenSpec root: ok
  Metadata: ok
  Git: repository detected (commits: yes, uncommitted changes: no, remote: none)
  Issues: none
```

**Exit codes**

- `0`: the report printed, even when a store reports issues.
- `1`: the report couldn't run (for example an unknown store id).

## openspec doctor

Reports relationship health for the resolved OpenSpec root.

```bash
openspec doctor                       # nearest openspec/ root above your cwd
openspec doctor --store team-context  # a registered store as the root
```

Doctor is read-only: it never clones, syncs, or repairs. It reports whether the root is healthy and whether each reference declared in `openspec/config.yaml` resolves on this machine. With no root above your cwd and no `--store`, it exits 1 and names your registered stores.

**Options**

| Flag | Effect |
|---|---|
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |
| `--json` | Print the health report as JSON. |

**Output**

```
Doctor

Root
  Location: /Users/you/projects/my-app
  OpenSpec root: ok

References
  - team-context: ok (/Users/you/stores/team-context)
```

With `--store`, the root is the store and the report adds a store line:

```
Using OpenSpec root: team-context (/Users/you/stores/team-context)
Doctor

Root
  Location: /Users/you/stores/team-context
  OpenSpec root: ok
  Store: team-context (metadata ok)

References
  (none declared)
```

```json
{
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest",
    "healthy": true,
    "status": []
  },
  "store": null,
  "references": [
    {
      "store_id": "team-context",
      "root": "/Users/you/stores/team-context",
      "status": []
    }
  ],
  "status": []
}
```

In a project with a [dedicated store checkout](../multi-repo/stores.md#using-stores-with-git-worktrees), `doctor` shows the checkout and binding file. The JSON `root` includes `binding`:

```
Root
  Location: /Users/you/work/web-app/openspec/.local/team-plans
  OpenSpec root: ok
  Store: team-plans (metadata ok)
  Bound checkout: /Users/you/work/web-app/openspec/.local/team-plans
  Binding file: /Users/you/work/web-app/openspec/.local/store-checkout.yaml
```

**Exit codes**

- `0`: the report printed, including when it lists issues.
- `1`: no root resolved (no `openspec/` above your cwd and no `--store`), an unknown `--store` id, or a dedicated project with no usable binding.

## openspec context

Prints the working context for the resolved OpenSpec root: the root plus every referenced store declared in `openspec/config.yaml`, each with a fetch command.

```bash
openspec context                       # nearest openspec/ root above your cwd
openspec context --store team-context  # a registered store as the root
openspec context --json                # agent brief
```

References that don't resolve on this machine land in a `Not available on this machine` section, each with a fix.

**Options**

| Flag | Effect |
|---|---|
| `--store <id>` | Use a registered store as the OpenSpec root instead of the current project. |
| `--json` | Print the agent brief as JSON. |
| `--code-workspace <path>` | Also write a VS Code workspace file for the set. |
| `--force` | Overwrite an existing `--code-workspace` file. |

**Output**

```
Working context for my-app (/Users/you/projects/my-app)

OpenSpec root
  my-app  /Users/you/projects/my-app

Referenced stores
  team-context  /Users/you/stores/team-context
    Fetch: openspec show <spec-id> --type spec --store team-context
```

With `--store`, the store is the whole set:

```
Using OpenSpec root: team-context (/Users/you/stores/team-context)
Working context for team-context (/Users/you/stores/team-context)

OpenSpec root
  team-context  /Users/you/stores/team-context

No references declared; the working set is this root alone.
```

```json
{
  "root": {
    "path": "/Users/you/projects/my-app",
    "source": "nearest",
    "role": "openspec_root"
  },
  "members": [
    {
      "role": "referenced_store",
      "id": "team-context",
      "path": "/Users/you/stores/team-context",
      "fetch": "openspec show <spec-id> --type spec --store team-context",
      "status": []
    }
  ],
  "status": []
}
```

**Writing a workspace file**

`--code-workspace` writes a VS Code workspace file at the path you give: one folder for the root, one `ref:<id>` folder per available referenced store. Unavailable references are skipped and named in the summary line, `Wrote /Users/you/projects/my-app/openspec.code-workspace (2 folders)`. The summary prints on stderr, so `--json` stdout stays one JSON document. An existing file exits 1 unless you pass `--force`.

```json
{
  "folders": [
    {
      "name": "my-app",
      "path": "/Users/you/projects/my-app"
    },
    {
      "name": "ref:team-context",
      "path": "/Users/you/stores/team-context"
    }
  ]
}
```

**Exit codes**

- `0`: the report printed.
- `1`: no root resolved (no `openspec/` above your cwd and no `--store`), or the `--code-workspace` write was refused.

## openspec workset

Composes, keeps, and opens personal working views. A workset is a saved, named list of folders you work across together.

```bash
openspec workset create checkout --member ~/projects/checkout-api --member web=~/projects/checkout-web
openspec workset list
openspec workset remove checkout --yes
```

| Subcommand | What it does |
|---|---|
| `create [name]` | Compose and save a named working view of folders you choose. |
| `list`, `ls` | Show saved worksets with their members. |
| `open <name>` | Open a saved workset in your tool (editor window or agent session). |
| `remove <name>` | Delete a saved workset (member folders are never touched). |

A workset is purely local:

- Its state lives in one folder: `~/.local/share/openspec/worksets/` (`$XDG_DATA_HOME/openspec/worksets/` when set; `%LOCALAPPDATA%\openspec\worksets\` on Windows).
- Nothing is written into the member folders, and nothing is committed or shared.
- Deleting that one folder removes every trace.

### openspec workset create

Saves a named working view of folders.

```bash
openspec workset create checkout \
  --member ~/projects/checkout-api \
  --member web=~/projects/checkout-web
```

In an interactive terminal, create prompts for whatever the flags didn't provide: the name, folders one at a time, a tool, then an offer to open the workset now. Outside one, a missing name or member is an error. A name that's already saved is always an error. Remove it first.

**Arguments**

| Argument | What it is |
|---|---|
| `name` | The workset name. Kebab-case: lowercase letters, numbers, single hyphens. Required outside an interactive terminal. |

**Options**

| Flag | Effect |
|---|---|
| `--member <member>` | Member folder as `<path>` or `<name>=<path>`, repeatable. The first is the primary. The path must be an existing folder, and the label defaults to the folder's own name. |
| `--tool <id>` | Preferred tool to open this workset with. Built-in ids: `code` (VS Code), `cursor` (Cursor). `claude` and `codex` are temporarily disabled. |
| `--json` | Print the saved workset as JSON. |

**Output**

```
Saved workset 'checkout' (2 members) to your machine.
Open it any time with: openspec workset open checkout
```

### openspec workset list

Shows saved worksets with their members, sorted by name.

```bash
openspec workset list   # alias: ls
```

**Options**

| Flag | Effect |
|---|---|
| `--json` | Print the worksets as JSON. |

**Output**

One block per workset: the name, its tool when it has one, then one `name  path` row per member. With nothing saved, list prints `No worksets saved. Create one with: openspec workset create`.

```
checkout
  checkout-api  /Users/you/projects/checkout-api
  web           /Users/you/projects/checkout-web
checkout-tool  (opens in VS Code)
  checkout-api  /Users/you/projects/checkout-api
```

With `--json`:

```json
{
  "worksets": [
    {
      "name": "checkout",
      "members": [
        {
          "name": "checkout-api",
          "path": "/Users/you/projects/checkout-api"
        },
        {
          "name": "web",
          "path": "/Users/you/projects/checkout-web"
        }
      ]
    }
  ],
  "status": []
}
```

### openspec workset open

Opens a saved workset in your tool. Editor tools (`code`, `cursor`) get a generated `.code-workspace` file. A window opens and the command returns. CLI agent tools (`claude`, `codex`) would take over this terminal with every member attached. They are temporarily disabled while that flow is reworked, so worksets open in an IDE for now.

```bash
openspec workset open checkout                # saved tool, or a prompt
openspec workset open checkout --tool cursor  # this tool just this once
```

**Arguments**

| Argument | What it is |
|---|---|
| `name` | The workset to open. |

**Options**

| Flag | Effect |
|---|---|
| `--tool <id>` | Open with this tool just this once. |

With no `--tool` and no saved tool, open prompts you to pick an installed tool. Outside an interactive terminal it exits 1 instead.

- A member folder that no longer exists is skipped with a warning. When the primary is missing, the next surviving member becomes the primary for this open. When no member folder exists, the open fails.
- `--json` is rejected: open hands the terminal to the tool and has no JSON mode.
- When the launch fails, the error ends with the manual route: the workspace file's path and the member list.

**Exit codes**

- Mirrors the tool: the command exits with the tool's own exit code, and a signal becomes `128+n` (`130` after Ctrl-C).
- `1`: unknown workset, no member folder available, or no usable tool.

### openspec workset remove

Deletes a saved workset and its generated `.code-workspace` file. Member folders are never touched.

```bash
openspec workset remove checkout --yes
```

In an interactive terminal, remove shows the workset and asks you to confirm. With `--json`, or outside a terminal, it requires `--yes` and exits 1 without it.

**Options**

| Flag | Effect |
|---|---|
| `--yes` | Confirm removal non-interactively. |
| `--json` | Print the removal as JSON. |

**Output**

```
Removed workset 'checkout'. Member folders were not touched.
```

## openspec version

Reports the running OpenSpec version and how this copy was installed.

```bash
openspec version                 # local version and install details
openspec version --json          # structured local report
openspec version --check         # also check for an update
openspec version --check --json  # structured local and update report
```

Without `--check`, this command is local and makes no network request. It works outside an OpenSpec project. The existing `openspec --version` flag remains the shortest form and prints only the bare version number.

**Options**

| Flag | Effect |
|---|---|
| `--json` | Print one versioned JSON document instead of text. |
| `--check` | Check for a newer release. npm, project and source installs ask the configured npm registry. The standalone install asks GitHub releases instead (see below). |

**Output**

For a global npm install:

```text
OpenSpec 1.13.2 (npm, global)
```

The install scope is `global`, `project`, `temporary` for an ephemeral runner such as npx, `source` for a checkout, or `standalone` for the [standalone install](../start/installation.md#install). OpenSpec omits details it cannot identify instead of guessing.

`--json` keeps unknown details as explicit `null` values:

```json
{
  "schemaVersion": 1,
  "version": "1.13.2",
  "install": {
    "location": "/opt/homebrew/lib/node_modules/@fission-ai/openspec",
    "packageManager": "npm",
    "scope": "global"
  }
}
```

With `--check`, an available update adds the latest version and a command when OpenSpec can identify a safe command for that install:

```text
OpenSpec 1.13.2 (npm, global)
Update available: 1.14.0
  npm install -g @fission-ai/openspec@latest
```

```json
{
  "schemaVersion": 1,
  "version": "1.13.2",
  "install": {
    "location": "/opt/homebrew/lib/node_modules/@fission-ai/openspec",
    "packageManager": "npm",
    "scope": "global"
  },
  "update": {
    "status": "available",
    "latest": "1.14.0",
    "command": "npm install -g @fission-ai/openspec@latest",
    "canSelfUpgrade": true
  }
}
```

Update status values:

| Status | Meaning |
|---|---|
| `available` | A safe version newer than the running version can be installed. |
| `current` | The check completed and found no newer version. |
| `disabled` | `OPENSPEC_NO_UPDATE_CHECK` is set, or (npm installs only) a registry override was rejected. `latest` is `null`. |
| `offline` | The registry or GitHub was unavailable, refused the request (for example a rate limit), or returned an unusable response. `latest` is `null`. |

For the standalone install, the update command is `openspec install`, and the check matches what that command can get: the newest stable release on GitHub that has its `SHA256SUMS` attached. A release published minutes ago whose files are not attached yet is not offered. npm registry settings do not apply to this check.

Because `--check` is an explicit request, it runs even when telemetry is off (`DO_NOT_TRACK`, `OPENSPEC_TELEMETRY=0`, `telemetry.enabled: false`) and in CI. It is turned off only by `OPENSPEC_NO_UPDATE_CHECK`, or, for npm installs, by a rejected non-HTTPS registry override. The background check in `openspec update` still stays off for all of these. Disabled and offline checks still exit 0 because update availability is advisory. This command never upgrades OpenSpec; `canSelfUpgrade` only reports whether the existing `openspec update` path could safely upgrade this copy.

**Exit codes**

- `0`: the local report printed, including disabled or offline update checks.
- `1`: command syntax was invalid, such as the unsupported `--upgrade` option.

## openspec install

Installs the standalone `openspec`. Run it from an npm or Homebrew install to switch, or from the standalone install to upgrade it in place.

```bash
openspec install          # newest release
openspec install 1.15.0   # a specific release
```

It runs the [install script](../start/installation.md#install), which picks the newest release whose files are all attached and the file for your machine, and checks it against that release's `SHA256SUMS`:

- **From a package manager**: installs to `~/.local/bin` (Windows: `%LOCALAPPDATA%\Programs\openspec`) and prints the command that removes the old copy, such as `npm uninstall -g @fission-ai/openspec`. It never removes that copy itself.
- **From the standalone install**: replaces the running file where it is, under its own name.

Afterwards it says which copy `openspec` now runs, since a package-manager copy earlier on your PATH keeps running until you remove it.

**Arguments**

| Argument | What it is |
|---|---|
| `version` | Release to install, like `1.15.0`. Optional; defaults to the latest. |

`OPENSPEC_INSTALL_DIR` and `OPENSPEC_INSTALL_NAME` choose another folder or file name.

**Exit codes**

- `0`: installed.
- `1`: the version isn't a release version, or the download or install failed. Your current copy is left as it was.

## openspec feedback

Submits feedback about OpenSpec.

```bash
openspec feedback "Validate output is hard to scan"
openspec feedback "Archive fails on Windows" --body "Steps: init, propose, archive. Error: EPERM."
```

The CLI files your message as a GitHub issue on the `Fission-AI/OpenSpec` repo through your `gh` CLI. The title becomes `Feedback: <message>`. The body uses the bug form's headings: your message under `What happened`, your `--body` text under `Details`, and a `Minimal steps to reproduce` section asking you to add the steps, since the CLI can't fill those in. A footer adds CLI version, platform, and timestamp. The issue gets the `feedback` label. If the repo doesn't define that label, the CLI retries without it and says so.

**Arguments**

| Argument | What it is |
|---|---|
| `message` | One-line summary. Becomes the issue title. Required. |

**Options**

| Flag | Effect |
|---|---|
| `--body <text>` | Longer description added to the issue body. |

**Output**

On success:

```
✓ Feedback submitted successfully!
Issue URL: https://github.com/Fission-AI/OpenSpec/issues/1234
```

Without `gh` installed, or with `gh` not logged in, nothing is submitted. The CLI prints your formatted feedback between `--- FORMATTED FEEDBACK ---` markers, then a link that opens the bug report form with the title, what happened (your message and `--body` text), CLI version, and environment (platform and Node version) filled in. You complete the rest of the form in the browser. The not-logged-in path adds `To auto-submit in the future: gh auth login`.

**Exit codes**

- `0`: issue created, or the manual-submission fallback ran (no `gh`, or `gh` not logged in).
- `1`: no message given.
- `gh`'s own code: `gh` failed after authentication (network, rate limit, issues disabled). The CLI reprints your feedback and the manual-submission URL first.

## openspec completion

Installs or generates shell completions.

```bash
openspec completion install        # detect your shell, install, wire up config
openspec completion generate zsh   # print the script to stdout
```

Supported shells: `zsh`, `bash`, `fish`, `powershell`. Every subcommand takes an optional shell argument. Omit it and the CLI detects your shell from the environment.

| Subcommand | What it does |
|---|---|
| `generate [shell]` | Print the completion script to stdout. |
| `install [shell]` | Write the script and configure your shell startup file. |
| `uninstall [shell]` | Remove the script and the config block. |

Installed with Nix, completions are already in place: the flake package ships the Bash, Fish, and Zsh scripts at the standard locations, so `install` is not needed ([Installation](../start/installation.md#nix)).

### openspec completion generate

Prints the script and writes nothing.

```
#compdef openspec

# Zsh completion script for OpenSpec CLI
# Auto-generated - do not edit manually

_openspec() {
  local context state line
  typeset -A opt_args
...
```

### openspec completion install

Writes the script and edits your shell config. Config edits sit between `# OPENSPEC:START` and `# OPENSPEC:END` markers. An existing script is backed up first (`.backup-<timestamp>` copy).

| Shell | Script location | Config edited |
|---|---|---|
| zsh | `~/.zsh/completions/_openspec` | `$ZDOTDIR/.zshrc` when `ZDOTDIR` is an absolute path, otherwise `~/.zshrc` |
| bash | `~/.local/share/bash-completion/completions/openspec` | `~/.bashrc` |
| fish | `~/.config/fish/completions/openspec.fish` | None: fish auto-loads it. |
| powershell | `OpenSpecCompletion.ps1` beside your profile | `$PROFILE` |

With Oh My Zsh installed, the script lands in `$ZSH_CUSTOM/completions/_openspec` instead (default `~/.oh-my-zsh/custom/completions/_openspec`).

A relative or `~`-prefixed `ZDOTDIR` is ignored, and `~/.zshrc` is edited instead. Running install again when the script is already current still adds the block to the `.zshrc` zsh reads.

**Options**

| Flag | Effect |
|---|---|
| `--verbose` | Also print the installed path, any backup path, and which config file was edited. |

**Output**

```
✓ Completion script installed and .zshrc configured successfully

Restart your shell or run: exec zsh
```

### openspec completion uninstall

Removes the script and the marked config block. It asks before touching your config (default: No).

For zsh, it cleans the `.zshrc` that install edits, and also `~/.zshrc` when an older install left a block there under `ZDOTDIR`. If a block can't be removed, uninstall names the file and exits 1.

**Options**

| Flag | Effect |
|---|---|
| `-y, --yes` | Skip confirmation prompts. |

**Output**

```
✓ Completion script removed from /Users/you/.zsh/completions/_openspec. Removed OpenSpec configuration from ~/.zshrc
```

**Exit codes**

- `0`: script generated, installed, or removed. A cancelled uninstall also exits 0.
- `1`: shell not supported or not detected, or an install or uninstall step failed.

## openspec change

Deprecated noun form of `show`, `list`, and `validate`. Every run warns and points to the verb-first commands, then runs anyway:

```
Warning: The "openspec change ..." commands are deprecated. Prefer verb-first commands (e.g., "openspec list", "openspec validate --changes").
Warning: "openspec change list" is deprecated. Use "openspec list".
add-rate-limit
```

| Deprecated | Use instead |
|---|---|
| `openspec change show <name>` | `openspec show <name>` |
| `openspec change list` | `openspec list` |
| `openspec change validate <name>` | `openspec validate <name>` (all changes: `openspec validate --changes`) |

The verb-first sections document the flags.

## openspec spec

Deprecated noun form of `show`, `list`, and `validate`. Every run warns and points to the verb-first commands, then runs anyway:

```
Warning: The "openspec spec ..." commands are deprecated. Prefer verb-first commands (e.g., "openspec show", "openspec validate --specs").
api
```

| Deprecated | Use instead |
|---|---|
| `openspec spec show <id>` | `openspec show <id>` |
| `openspec spec list` | `openspec list --specs` |
| `openspec spec validate <id>` | `openspec validate <id>` (all specs: `openspec validate --specs`) |

The verb-first sections document the flags.
