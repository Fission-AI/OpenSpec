---
"@fission-ai/openspec": patch
---

The Sync skill is a little over half as long, and opens extra instructions only when it needs them: when a change retires a capability, or when you name which delta specs to sync. One thing works differently: when a MODIFIED requirement in a delta leaves out a scenario the main spec has, Sync now stops for that spec and names the scenarios, as `openspec archive` does, instead of merging the rest. Run `openspec update` after upgrading to refresh your installed skills.
