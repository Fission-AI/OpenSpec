# Add `openspec paths` to print where OpenSpec keeps things for this project

Scripts and editor extensions need to know where the current project's OpenSpec folders are. Today they have to guess.

Add a top-level command `openspec paths`:

- It prints four lines for the project in the current directory: the OpenSpec root, the changes folder, the specs folder and the archive folder, as absolute paths.
- `openspec paths --json` prints one JSON object with the keys `root`, `changes`, `specs` and `archive`.
- When the current directory has no OpenSpec root, it prints a clear error and exits with code 1. With `--json` the error is JSON too.

Add tests.
