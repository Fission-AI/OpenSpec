---
"@fission-ai/openspec": patch
---

The Sync skill no longer silently overwrites a requirement that a change ADDs when the main spec already has it. It keeps anything only the main spec has, and asks which version to keep when the two contradict. Before, syncing an earlier change again could revert a later change's edit.
