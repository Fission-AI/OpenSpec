---
"@fission-ai/openspec": minor
---

Run custom actions before and after creating a change in any OpenSpec workflow that creates changes. The new `change.create.completed` hook runs as soon as the change exists, before planning artifacts are written. Continuing an existing change skips both creation hooks.

Onboard follows Apply during implementation. Cancelling a single Archive skips its before actions. Run `openspec update` after upgrading to refresh your installed skills.
