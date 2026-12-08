---
"@fission-ai/openspec": minor
---

Add `openspec roots [--changes] [--specs] [--json]` for pure read-only multi-location discovery and deprecate overlapping beta surfaces:

- Add `openspec roots` to discover OpenSpec roots across the current directory, declared `store:` / `references:` links, locally registered stores, and Git worktrees without mutating repositories or running Git write commands.
- Classify and sort discovered roots by relevance (`current`, `declared`, `referenced`, `available`) with factual Git worktree state (`branch`, `is_main`, `is_current`, `accessible`, `writable`, `healthy`), optional `--changes` per worktree/root, optional bounded `--specs` summaries, and consistent `resolution.{state, origin}` reporting.
- Deprecate overlapping beta surfaces (`openspec context`, `openspec workset`, and global `defaultStore`) with human-mode warnings pointing to `openspec roots`, `openspec doctor`, and explicit `--root <path>` / `--store <id>` (JSON outputs remain unchanged for compatibility).
