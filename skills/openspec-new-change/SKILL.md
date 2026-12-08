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

**Root selection:** By default, commands target the nearest local `openspec/` root (or its declared `store:` pointer). To discover roots, locate a change in another Git worktree or checkout, or target a registered alias, run `openspec roots --changes --json` — treat `current`, `declared`, and `referenced` roots as relevant to this repo, and ask before targeting an unrelated `available` root. Pass `--root <path>` (required for secondary Git worktrees, even when the repo has a `store_id`) or `--store <id>` (for a registered primary checkout) on every root-aware command, keeping the chosen flag sticky on follow-ups (command hints already carry it). If writing to an external root or creating a Git worktree is blocked by filesystem, tool, or sandbox permissions, stop and ask the user instead of working around it.

**Project check:** These steps expect a project that already uses OpenSpec. Before the first step that writes anything (`new change`, `archive`, `sync specs`, or authoring an artifact file), confirm the project has a root (unless a step below performs this check): run `openspec list --json` (with `--root <path>` or `--store <id>` when targeting a non-local root). Read the JSON even if the command exits non-zero.

If `root` is an object, continue. If `"root": null`, inspect `resolution` and `status` before assuming the project is uninitialized. Commands such as `openspec new change` can create a root as a side effect.

If `resolution.state` is `"broken"` (or, on older CLIs without `resolution`, a `status` error message starts with `Declared in` or `Invalid store declaration in`), OpenSpec is configured or explicitly targeted here, but resolution failed. Stop before writing and show the user that error's `message` and `fix`. Do not treat it as uninitialized and do not follow the branches below.

Otherwise (`resolution.state` is `"unconfigured"` or no root is configured), what happens next depends on how this workflow was reached:

- **Auto-selected**: you chose this workflow yourself, without the user naming OpenSpec, naming this skill, or invoking this skill by name. Stop using OpenSpec and answer the request normally, as you would with no OpenSpec installed. Do not ask them to set anything up and do not mention OpenSpec setup.
- **Explicit OpenSpec request**: the user named OpenSpec, named this skill, or invoked this skill by name. If they asked to inspect existing roots/changes or named a root or change that may live elsewhere, run `openspec roots --changes --json` (read-only) first so you can name concrete roots or resume in the right location. Otherwise, stop before writing and ask how to proceed: set this project up (`openspec init`), target an existing root or store (`openspec roots --json`, then `--root <path>` or `--store <id>`), or continue without OpenSpec for this request. Wait for their answer.

In both branches, never create the root as a side effect: do not run `openspec init` until the user asks for it, do not hand-create `openspec/` files, and do not let a command create it.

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

   Use `openspec instructions create --json` (with `--root <path>` or `--store <id>` when targeting a non-local root) as the **Project check** for creation. Follow the root and error rules above. If an older CLI returns JSON without a `root` field, use `openspec list --json` for the check and continue without lifecycle actions.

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
