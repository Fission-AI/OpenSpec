---
"@fission-ai/openspec": minor
---

Use the same store from several Git worktrees without their work mixing. A project can now say where its copy of the store lives:

```yaml
# openspec/config.yaml
store:
  id: team-plans
  path: .planning
```

Each worktree then plans in its own copy at that path, and `--store team-plans` inside the project uses it too. When the copy is missing, the command stops and prints the `git worktree add` command that creates it. OpenSpec never falls back to the registered checkout. `references:` entries take a `path` the same way.

`--store <id>` run from inside a checkout of that store now uses that checkout instead of jumping to the registered one. `openspec doctor` shows how the store was found, and `openspec store list` shows the copy the current project uses.

Older OpenSpec versions reject the new `store:` form, so upgrade before committing it. Run `openspec update` after upgrading to refresh your installed skills.
