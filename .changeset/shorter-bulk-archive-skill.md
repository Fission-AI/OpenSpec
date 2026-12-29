---
"@fission-ai/openspec": patch
---

The Bulk archive skill is about 40% shorter, and opens extra instructions only when it needs them: when the project has no OpenSpec root, or when the project sets context or archive guidance. It now waits for your confirmation before it changes a main spec or moves a change, even when your request already names the changes. Run `openspec update` after upgrading to refresh your installed skills.
