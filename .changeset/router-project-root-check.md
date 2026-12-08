---
"@fission-ai/openspec": patch
---

Fix the `/openspec` router skill to reuse the shared project-root check used by workflow skills, so projects declaring an unregistered or malformed store report the error and fix instead of being treated as uninitialized.
