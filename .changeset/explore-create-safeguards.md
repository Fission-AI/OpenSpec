---
"@fission-ai/openspec": patch
---

The Explore skill again has safeguards that were lost when it was shortened in 2.4.2. If a change can't be created, for example because the name is taken, the agent stops instead of carrying on into the existing change. It also no longer assumes a custom schema keeps specs in `specs/`.

Explore now applies the context and rules from a linked preset whenever it writes planning files, including in a change that already exists.

Run `openspec update` after upgrading to refresh your installed skills.
