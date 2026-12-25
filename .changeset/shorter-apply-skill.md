---
"@fission-ai/openspec": patch
---

The Apply skill is less than half its previous length: about 850 words instead of 1,900. The steps for a project that isn't set up for OpenSpec, and for project context and guidance, moved into reference files that the agent reads only when it needs them.

Apply still ticks each task as soon as it's done. It now confirms the ticks with the CLI once, when it finishes or pauses, instead of after every task, so long changes use less of the agent's context.

Run `openspec update` after upgrading to refresh your installed skills.
