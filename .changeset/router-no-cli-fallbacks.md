---
"@fission-ai/openspec": patch
---

When `/openspec` needs a skill you haven't installed, it now tells you how to add it instead of trying to perform the workflow another way.

Requests with multiple steps run in order and stop at the first missing skill, preserving any work already completed.

Onboarding now uses the same archive workflow as regular changes and accurately summarizes what was completed.

Run `openspec update` to get the latest skill instructions. CLI commands and profiles remain unchanged.
