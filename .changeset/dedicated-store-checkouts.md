---
"@fission-ai/openspec": minor
---

Worktrees and clones can now use separate store checkouts, allowing agents to work in parallel without writing to the same planning files.

Set `checkout: dedicated` in your store configuration. Agents using the updated OpenSpec skills set up a checkout when needed and reuse it in future sessions.

Use `openspec store bind` and `openspec store unbind` to manage checkouts manually. Shared checkouts remain the default. Older CLI versions do not support the new configuration.

`--store <id>` run from inside a checkout of that store now uses that checkout instead of the registered one.
