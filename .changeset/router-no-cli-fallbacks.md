---
"@fission-ai/openspec": patch
---

The `/openspec` router no longer substitutes CLI commands for a workflow skill that isn't installed. It tells you which skill to add and leaves that work undone. A multi-step request runs in order and stops at the step whose skill is missing. Onboarding now archives its change through the archive workflow instead of `openspec archive --yes`, and its recap no longer claims an archive that didn't happen. Run `openspec update` to refresh installed skills; it also removes the router's retired `references/without-skills.md`. CLI commands and profiles are unchanged.
