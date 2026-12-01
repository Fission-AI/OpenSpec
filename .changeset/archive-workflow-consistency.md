---
"@fission-ai/openspec": patch
---

Fixed a regression where the update skill recommended `openspec archive` instead of the archive workflow. The CLI can reject spec changes that the archive skill can reconcile.

Deterministic spec merging in `openspec archive` is now in maintenance mode. We'll continue fixing bugs, but don't plan to add new merge features. Existing workflows remain supported and require no changes.

See [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033) for our future direction.
