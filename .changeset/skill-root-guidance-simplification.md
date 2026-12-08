---
"@fission-ai/openspec": minor
---

Simplify skill root-selection guidance, adopt structured `resolution` state in skills, and add conditional external-root/worktree reference guidance:

- Replace the long 12-command `STORE_SELECTION_GUIDANCE` paragraph across all 12 workflow skills with concise `--root <path>` / `--store <id>` + `openspec roots --json` guidance.
- Adopt structured `resolution.state === "broken"` checking in `PROJECT_ROOT_GUARD` and `ROUTER_PROJECT_ROOT_GUARD` (retaining backwards-compatible `Declared in` / `Invalid store declaration in` fallback for older CLIs) and coordinate with the #2363 router fix.
- Add conditional `skills/openspec/references/external-roots.md` teaching `openspec roots` relevance tiers (`current`/`declared`/`referenced` vs `available`), `--root` vs `--store`, and sandbox-honest Git worktree handling.
- Add `--store <id>` parity to `openspec templates` (completing full `--root` + `--store` symmetry across all 13 root-aware commands) and remove deprecated `openspec context` usage from `propose` templates.
