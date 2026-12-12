---
"@fission-ai/openspec": patch
---

Ask before replacing edited global skills during init or update. Switching to global skills now keeps the project intact if you decline. `openspec update --dry-run --json` reports which global files could change and whether OpenSpec detected edits.
