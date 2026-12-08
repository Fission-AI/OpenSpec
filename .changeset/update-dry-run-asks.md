---
"@fission-ai/openspec": minor
---

`openspec update --dry-run --json` now includes an `asks` boolean. It is `true` when the real update, run in a terminal, would ask at least one question about the project, such as where to keep its skills or whether to clean up older files. The offer to upgrade the CLI itself is not counted. Scripts and apps can use it to open a terminal only for the projects that need an answer and update the rest directly.
