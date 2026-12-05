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

Put an existing Store checkout at that path in each code worktree, then run normal OpenSpec commands without extra flags. An explicit `--store team-plans` also respects the path. If the checkout is missing or has the wrong Store ID, OpenSpec stops instead of falling back to the registered checkout. Git still handles creating and choosing branches for the checkouts.
