# When there is no OpenSpec root

Use this when `openspec list --json` or `openspec instructions create --json` reports `"root": null`. Read the JSON even if the command exits non-zero. Do not retry or work around a missing root.

If a `status` message starts with `Declared in` or `Invalid store declaration in` and names the project's `openspec/config.yaml` (or `config.yml`), the project uses a store this machine cannot resolve. Show the user the `message` and `fix`. Stop before writing. Do not treat the project as uninitialized.

If the project does not use OpenSpec:

- If you selected Explore automatically and the user did not ask for OpenSpec or this skill, help them normally. Do not mention OpenSpec setup.
- If the user asked for OpenSpec or this skill, keep exploring the code. Mention the missing root in one line at the end of your reply, not at the start. Before writing anything, ask whether to initialize the project (`openspec init`), use an existing store (`--store <id>`), or continue without OpenSpec. Wait for their answer.

Never create an OpenSpec root as a side effect. Run `openspec init` only when the user asks. Do not create `openspec/` files by hand or run `openspec new change` without a root. After setup or store selection, check the root again before writing.
