---
"@fission-ai/openspec": patch
---

Preset edge cases: malformed flow-style or JSON-style `.openspec.yaml` metadata that names a preset now reports `preset_unreadable` instead of silently ignoring the preset, `preset add` stops when `config.yaml` changes while a preset downloads, and relative folder links written through a symlinked `openspec/` directory resolve back to the preset collection.
