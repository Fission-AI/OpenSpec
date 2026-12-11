---
"@fission-ai/openspec": minor
---

A project can now give each copy of its code repo (a Git worktree or clone) its own checkout of the planning store, so parallel agents stop writing into one shared folder. Declare `store: { id, checkout: dedicated }` in `openspec/config.yaml`. The first OpenSpec command in a new copy fails with `store_checkout_unbound`, and the workflow skills follow its `fix`: they create a checkout, run the new `openspec store bind <path>`, and carry on. `openspec store unbind` forgets a binding without deleting the checkout, and `openspec doctor` shows the bound checkout and the binding file. Projects on plain `store: <id>` are unchanged. Every CLI that touches a project using the map form must support it, and older CLIs stop with `invalid_store_pointer`.

`--store <id>` run from inside a checkout of that store now uses that checkout instead of the registered one.
