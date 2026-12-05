---
"@fission-ai/openspec": minor
---

Add universal `--root <path>` addressing and read-only multi-location discovery (`openspec context --all`) so planning works seamlessly across agent sessions, Git worktrees, and repositories without OpenSpec managing Git:

- Add `--root <path>` across all 12 root-aware commands (`new change`, `status`, `instructions`, `lifecycle actions`, `list`, `show`, `validate`, `archive`, `doctor`, `context`, `schemas`, `view`) with provenance inference for linked Git worktrees (`actionContext`, sticky CLI hints, and `references:` self-deduplication).
- Add `openspec context --all [--json]` to discover local and registered planning locations, specs, Git worktrees, active changes (with each change's concrete `rootPath`), and health diagnostics.
- Guard upward local `openspec/` root discovery at `.git` boundaries so nested coding-tool worktrees (e.g. `.claude/worktrees/`) do not silently escape into a parent checkout.
- Simplify shared workflow skill instructions (`STORE_SELECTION_GUIDANCE` and `PROJECT_ROOT_GUARD`), shrinking generated `skills/` below `main` while teaching `--root <path>`, `openspec context --all`, and agent-native Git worktree isolation.
