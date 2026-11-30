---
"@fission-ai/openspec": patch
---

Fixed the update skill recommending `openspec archive` instead of handing off to the archive workflow. The CLI can reject spec changes that the archive skill can reconcile.

Deterministic spec merging in `openspec archive` is now in maintenance mode. Existing CLI workflows continue to work unchanged. See [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033) for the planned transition.
