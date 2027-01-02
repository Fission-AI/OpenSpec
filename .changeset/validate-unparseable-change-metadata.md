---
"@fission-ai/openspec": patch
---

- `openspec validate` now fails a change whose `.openspec.yaml` cannot be parsed (a YAML syntax error or a duplicate key) instead of passing it, so `validate --strict` in CI catches metadata that `status` and `instructions` already reject. `openspec archive` refuses such a change with delta specs at its validation gate, before it touches any file, for the same reason.
- `openspec change validate --json` now exits 1 when the change is invalid. Before, it printed `"valid": false` but exited 0.
