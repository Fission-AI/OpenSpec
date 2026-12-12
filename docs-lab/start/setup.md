# Set up your project

> Connect OpenSpec to your coding agent and get ready for your first change.

**Upgrading a project?** Follow the [2.0 guide](../help/upgrade-to-2.md) if it uses OpenSpec 1.x, or the [2.1 guide](../help/upgrade-to-2-1.md) if it uses OpenSpec 2.0. Both explain how to save edits to built-in skills before updating.

## Initialize your project

If your [installation assistant](installation.md#install-with-your-ai-assistant) already ran init, check its summary in step 3.

1. **Run init** in a terminal at the root of your project. Use the same command if you just cloned a teammate's repo and need to set up OpenSpec on your machine.

   ```bash
   openspec init
   ```

2. **Choose your coding tool** if OpenSpec shows a picker. Check which tools are selected. Use Space to change the selection, then press Enter.

3. **Look for `OpenSpec Setup Complete`.** OpenSpec reports where it put the skills and whether it created or found `openspec/config.yaml`.

Open your coding agent in the project. If it was already open, restart it so it can pick up the skills. Follow the [Quickstart](quickstart.md) to ask the agent for your first change and review the plan it writes.

## What changed in my repo?

- **`openspec/`** holds your project settings, specs, and changes. Commit it so teammates can work from the same files.
- **`.agents/skills/`** appears in the repo if the project keeps its own skills. Commit this folder and any tool-specific entries OpenSpec created. By default, new projects use skills installed on your machine. See [Where skills go](../reference/supported-tools.md#where-skills-go) for the paths.

If your team keeps planning in another repo, see [Stores](../multi-repo/stores.md).
