---
"@fission-ai/openspec": minor
---

`openspec update --dry-run --json` now includes an `asks` boolean that reports whether an interactive update would prompt the user. Scripts and apps can use it to open a terminal only for the projects that need one and update the rest directly. `asks` is always `false` with `--force` and excludes the CLI upgrade prompt.
