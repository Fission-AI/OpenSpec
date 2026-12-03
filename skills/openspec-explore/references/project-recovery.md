# When there is no OpenSpec root

Use this when `openspec list --json` reports `"root": null`. The command also exits non-zero. That is the answer, not a broken CLI, so read the JSON instead of retrying or working around it.

**A store this machine cannot resolve.** If a message in the JSON's `status` starts with `Declared in` or `Invalid store declaration in` and names this project's `openspec/config.yaml` (or `config.yml`), the project does use OpenSpec, through a store it declares. Do not treat it as uninitialized. Show the user that entry's `message` and `fix`, and write nothing until it is resolved.

**No OpenSpec here.** Otherwise the project is not set up, and what happens next depends on how you got here:

- You picked Explore yourself, and the user did not name OpenSpec or this skill: set OpenSpec aside and help with the request as you would without it. Do not ask them to set anything up and do not mention OpenSpec setup.
- The user named OpenSpec, named this skill, or invoked it by name: keep exploring. The code is still there to read. There are just no specs or changes. Do not open with the missing root. Mention it in a line at the end of your reply. Before anything would be written, stop and ask how to proceed: set this project up (`openspec init`), use a store they already have (`--store <id>`), or continue without OpenSpec. Wait for their answer.

Either way, never create the root as a side effect. Do not run `openspec init` until the user asks for it, do not create `openspec/` files by hand, and do not run `openspec new change`, which would create the root.
