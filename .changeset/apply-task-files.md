---
"@fission-ai/openspec": minor
---

`openspec instructions apply --json` now names the files that hold a change's tasks, in a new `trackingFiles` field. The Apply skill ticks each task in its task file, and the Verify skill reads the tasks there and takes the counts from `progress`.

The parsed `tasks` list in the same reply is deprecated. It is still returned, unchanged, so older skills and scripts keep working, and it will be removed in the next major version (#2487). If you read `tasks` in a script, switch to `trackingFiles` and `progress`.

Run `openspec update` after upgrading to refresh your installed skills.
