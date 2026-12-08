---
"@fission-ai/openspec": minor
---

Add universal, fail-closed `--root <path>` addressing, `.git` boundary protection for local root discovery, and structured root-resolution metadata in CLI JSON failures:

- Add `--root <path>` across all 13 root-aware commands (`archive`, `context`, `doctor`, `instructions`, `lifecycle actions`, `list`, `new change`, `schemas`, `show`, `status`, `templates`, `validate`, `view`) with read-only linked-worktree store provenance, sticky selector hints, `references:` self-deduplication, and fail-closed rejection of config-only store pointer directories (`root_is_store_pointer`).
- Stop upward `openspec/` discovery at `.git` boundaries (files or directories) so nested coding-tool worktrees (e.g. `.claude/worktrees/<name>/`) cannot silently escape into an enclosing checkout.
- Include additive `resolution: { state, origin }` metadata in CLI JSON root-selection failure payloads so callers and skills can distinguish unconfigured repositories from broken project pointers, stale global defaults, or explicit selector errors without parsing error prose (#2364).
