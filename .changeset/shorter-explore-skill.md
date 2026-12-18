---
"@fission-ai/openspec": patch
---

The Explore skill is less than half its previous length: about 1,400 words instead of 3,300. Most of the advice on how to think, the example dialogues and the repeated guardrails are gone.

The steps for creating a change, and for handling a project that isn't set up for OpenSpec, moved into reference files that the agent reads only when the conversation needs them. Explore still never writes code, and still asks before it writes planning files. The rules for stores, custom schemas and Create lifecycle actions are kept, in fewer words.

Run `openspec update` after upgrading to refresh your installed skills.
