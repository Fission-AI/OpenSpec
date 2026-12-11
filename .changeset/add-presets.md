---
"@fission-ai/openspec": minor
---

Added presets, for using the same OpenSpec setup in many projects. A preset holds a schema, plus any context, rules, operation guidance and lifecycle actions. Link one from a git repo or a local folder with `openspec preset add`, move to its latest version with `openspec preset update`, and turn a project's own setup into a preset with `openspec preset extract`. Update OpenSpec everywhere before you link a preset: older versions ignore the link without a warning.
