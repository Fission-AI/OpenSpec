---
"@fission-ai/openspec": patch
---

### Bug Fixes

- `openspec validate` now fails a change whose `.openspec.yaml` cannot be parsed (a YAML syntax error or a duplicate key) instead of passing it, so `validate --strict` in CI catches metadata that `status` and `instructions` already reject. `openspec archive` refuses such a change at its validation gate for the same reason.
