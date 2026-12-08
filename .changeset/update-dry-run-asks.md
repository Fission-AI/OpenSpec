---
"@fission-ai/openspec": minor
---

`openspec update --dry-run --json` now includes an `asks` boolean. It is `true` when the real update, run in a terminal, would ask at least one question, such as where to keep a project's skills or whether to clean up older files. Scripts and apps can use it to open a terminal only for the projects that need an answer and update the rest directly.
