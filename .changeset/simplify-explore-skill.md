---
"@fission-ai/openspec": patch
---

Explore is now a conversation instead of a scripted discovery process. Its instructions are about a quarter of their previous length. The agent checks your code, specs, and changes before it asks you anything, and nothing pushes it toward a summary or a proposal.

The steps for creating a change, recording a decision in an existing change, and handling a project without OpenSpec moved into reference files that the agent reads only when the conversation needs them. Explore still never writes code, and still writes planning artifacts only when you ask or accept its offer. Stores, custom schemas, and Create lifecycle actions work as before.

Run `openspec update` after upgrading to refresh your installed skills.
