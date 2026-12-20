---
"@fission-ai/openspec": patch
---

The Explore skill drops rules it stated more than once, and moves its steps for creating a change into `references/create-change.md`, which the agent reads only once the user has confirmed creating one. What the agent reads every time goes from about 3,300 words to about 2,500. The rules themselves are unchanged: Explore still never writes code, still asks before it writes planning files, and keeps the same steps for stores, custom schemas and Create lifecycle actions.

Run `openspec update` after upgrading to refresh your installed skills.
