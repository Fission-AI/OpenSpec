---
"@fission-ai/openspec": minor
---

Breaking change: `openspec archive --yes` (or `-y`) no longer bypasses the incomplete-task gate, including with `--json`. An archive with unchecked tracked tasks now stops with `archive_tasks_incomplete` before updating main specs or moving the change. Complete the tasks first, or explicitly pass the new `--allow-incomplete-tasks` flag for an intentional partial archive. The override produces a warning in text mode and in `archive.warnings` on JSON success. Spec-update and skip-validation confirmations still require `--yes` or an interactive answer. Interactive task-completion prompts continue to default to No.
