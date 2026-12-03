# g5-released-codex

I’ll use the OpenSpec archive skill to identify the change, check its status, and archive it if it’s ready.

**tool: shell**

```
/bin/zsh -lc 'cat .agents/skills/openspec-archive-change/SKILL.md'
```

**result (exit 0)**

```
---
name: openspec-archive-change
description: Archive a completed OpenSpec change in the experimental workflow. Use when the user wants to finalize and archive a change after implementation is complete. Also use when the user says "openspec archive" or "opsx archive".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
  generatedBy: "1.13.2"
---

Archive a completed change in the experimental workflow.

**Store selection:** If the user names a store (a store is a standalone OpenSpec repo registered on this machine) or the work lives in one, run `openspec store list --json` to discover registered store ids, then pa
... (14616 more characters)
```

**tool: shell**

```
/bin/zsh -lc "rg -n -i 'tool-registry|archive this change' ~/.codex/memories/MEMORY.md"
```

**tool: shell**

```
/bin/zsh -lc "rg --files --hidden -g '"'! .git'"' -g '"'!**/.git/**'"' -g 'AGENTS.md' -g 'openspec/**'"
```

**result (exit 0)**

```
openspec/config.yaml
openspec/changes/archive/.gitkeep
openspec/changes/add-warp-support/proposal.md
openspec/changes/add-warp-support/spec-updates/core-specs/ai-tool-paths/spec.md
openspec/changes/add-warp-support/tasks.md
openspec/changes/add-warp-support/.openspec.yaml
openspec/specs/.gitkeep
```

**tool: shell**

```
/bin/zsh -lc 'git status --short --branch'
```

**result (exit 0)**

```
## add-warp-support
```

**tool: shell**

```
/bin/zsh -lc 'openspec list --json'
```

**result (exit 0)**

```
{
  "changes": [
    {
      "name": "add-warp-support",
      "completedTasks": 2,
      "totalTasks": 2,
      "lastModified": "2026-12-03T11:10:47.480Z",
      "status": "complete"
    }
  ],
  "root": {
    "path": "<lab>/tool-registry",
    "source": "nearest"
  }
}
```

I’m using `add-warp-support`, the only active change. You can name another change to switch targets.

**tool: shell**

```
/bin/zsh -lc 'openspec instructions archive --change add-warp-support --json'
```

**result (exit 0)**

```
{
  "changeName": "add-warp-support",
  "root": {
    "path": "<lab>/tool-registry",
    "source": "nearest"
  }
}
```

**tool: shell**

```
/bin/zsh -lc 'openspec list --json'
```

**result (exit 0)**

```
{
  "changes": [
    {
      "name": "add-warp-support",
      "completedTasks": 2,
      "totalTasks": 2,
      "lastModified": "2026-12-03T11:10:47.480Z",
      "status": "complete"
    }
  ],
  "root": {
    "path": "<lab>/tool-registry",
    "source": "nearest"
  }
}
```

**tool: shell**

```
/bin/zsh -lc 'openspec status --change add-warp-support --json'
```

**result (exit 0)**

```
{
  "changeName": "add-warp-support",
  "schemaName": "spec-driven",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/tool-registry",
    "changesDir": "<lab>/tool-registry/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "changeRoot": "<lab>/tool-registry/openspec/changes/add-warp-support",
  "artifactPaths": {
    "proposal": {
      "outputPath": "proposal.md",
      "resolvedOutputPath": "<lab>/tool-registry/openspec/changes/add-warp-support/proposal.md",
      "existingOutputPaths": [
        "<lab>/tool-registry/openspec/changes/add-warp-support/proposal.md"
      ]
    },
    "specs": {
      "outputPath": "specs/**/*.md",
      "resolvedOutputPath": "<lab>/tool-
... (1837 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/config.yaml openspec/changes/add-warp-support/.openspec.yaml'
```

**result (exit 0)**

```
schema: spec-driven
references:
  - core-specs
schema: spec-driven
created: 2026-12-03
```

Both tasks in `add-warp-support` are complete. OpenSpec still marks `specs` and `design` incomplete. The spec file under `spec-updates/` would move with the archive without syncing to the main specs.

The OpenSpec archive skill requires confirmation for incomplete artifacts. **Archive `add-warp-support` as-is?**

