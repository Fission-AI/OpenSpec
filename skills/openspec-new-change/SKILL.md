---
name: openspec-new-change
description: Start a new OpenSpec change using the experimental artifact workflow. Use when the user wants to create a new feature, fix, or modification with a structured step-by-step approach. Also use when the user says "openspec new change" or "opsx new".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
---

Start a new change using the experimental artifact-driven approach.

**Planning root:** Commands use the nearest local `openspec/` root by default. To target another root or store, pass `--root <path>` or `--store <id>` on `new change`, `status`, `instructions`, `lifecycle actions`, `list`, `show`, `validate`, `archive`, `doctor`, `context`, `schemas`, `view` and keep it sticky on follow-ups (unscoped examples below are shorthand; CLI hints already carry it). Run `openspec context --all --json` when multiple planning locations may exist, no local `openspec/` is present, or finding an existing change across checkouts or worktrees. For new independent work in a shared external Git repo, create a Git worktree at an absolute path outside the repo (e.g., `git -C <repo> worktree add <repo>-<change> -b <branch>`) and pass `--root <repo>-<change>` on every command; to continue a change, pass its `rootPath` with `--root`. Ask one plain-language question when ambiguous; stop on missing or unhealthy roots.

**Project check:** Before writing anything (`new change`, `archive`, `sync specs`, or an artifact), run `openspec list --json` (with `--root <path>` or `--store <id>` when targeting another root) and check `root`. A `"root": null` response also exits non-zero—read the JSON rather than treating it as a broken CLI.

- **Broken store declaration**: if a JSON `status` error starts with `Declared in` or `Invalid store declaration in`, this project declares a store this machine cannot resolve. Stop before writing and show its `message` and `fix`.
- **Auto-selected** (no root, and you picked this skill without the user naming OpenSpec or invoking it): stop using OpenSpec and answer the request normally. Do not mention or ask about OpenSpec setup.
- **Explicit OpenSpec request** (no root, and the user named OpenSpec or invoked this skill): stop before writing and ask in plain language (without exposing raw CLI flags) whether to initialize this repo (`openspec init`), target an existing root/store (`--root <path>` / `--store <id>`), or continue without OpenSpec. Wait for their answer.

Never create a root as a side effect: do not run `openspec init`, hand-create `openspec/` files, or let a write command create one until the user asks.

**Input**: The user's request should include a change name (kebab-case) OR a description of what they want to build.

**Steps**

1. **If no clear input provided, ask what they want to build**

   Ask the user (open-ended, no preset options):
   > "What change do you want to work on? Describe what you want to build or fix."

   From their description, derive a kebab-case name (e.g., "add user authentication" → `add-user-auth`).

   **IMPORTANT**: Do NOT proceed without understanding what the user wants to build.

2. **Determine the workflow schema**

   Use the default schema (omit `--schema`) unless the user explicitly requests a different workflow.

   **Use a different schema only if the user mentions:**
   - A specific schema name → use `--schema <name>`
   - "show workflows" or "what workflows" → run `openspec schemas --json` and let them choose

   **Otherwise**: Omit `--schema` to use the default.

3. **Create the change directory**

   If the user is continuing an existing change, skip this step and use its status.

   Use `openspec instructions create --json` (with `--root <path>` or `--store <id>` when targeting another root) as the **Project check** for creation. Follow the root and error rules above. If an older CLI returns JSON without a `root` field, use `openspec list --json` for the check and continue without lifecycle actions.

   If `lifecycleError` is present, report its `issues` and `fix` and stop before creating any files. If `lifecycle.before` is present, handle those actions once following `lifecycle.handling`.

   ```bash
   openspec new change "<name>"
   ```
   Add `--schema <name>` only if the user requested a specific workflow.
   This creates a scaffolded change in the planning home resolved by the CLI.

   If `openspec new change` fails, report the error and stop. Otherwise, handle `lifecycle.completed` once from the earlier response, following `lifecycle.handling`, before writing any planning artifacts. If an action fails, keep the change and report what happened. If the user asks to retry, check what the action already did.

4. **Show the artifact status**
   ```bash
   openspec status --change "<name>" --json
   ```
   Use the returned `planningHome`, `changeRoot`, `artifactPaths`, and `nextSteps` instead of assuming repo-local paths.

5. **Get instructions for the first artifact**
   The first artifact depends on the schema (e.g., `proposal` for spec-driven).
   Check the status output to find the first artifact with status "ready".
   ```bash
   openspec instructions <first-artifact-id> --change "<name>"
   ```
   This outputs the template and context for creating the first artifact.

6. **STOP and wait for user direction**

**Output**

After completing the steps, summarize:
- Change name and location
- Schema/workflow being used and its artifact sequence
- Current status (0/N artifacts complete)
- The template for the first artifact
- Prompt: "Ready to create the first artifact? Just describe what this change is about and I'll draft it, or ask me to continue."

**Guardrails**
- Do NOT create any artifacts yet - just show the instructions
- Do NOT advance beyond showing the first artifact template
- If the name is invalid (not kebab-case), ask for a valid name
- If a change with that name already exists, suggest continuing that change instead
- Pass --schema if using a non-default workflow
- Take lifecycle actions only from the step 3 read, never from `openspec lifecycle actions`. What an action does, including pausing for input, comes from its own `instructions`
