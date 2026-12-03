# d2-implement-codex-released-cli

I’ll use the OpenSpec apply skill to find the change, check its tasks, and verify the implementation.

**tool: shell**

```
/bin/zsh -lc 'cat .agents/skills/openspec-apply-change/SKILL.md'
```

**result (exit 0)**

```
---
name: openspec-apply-change
description: Implement tasks from an OpenSpec change. Use when the user wants to start implementing, continue implementation, or work through tasks. Also use when the user says "openspec apply", "opsx apply", or "openspec implement".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
---

Implement tasks from an OpenSpec change.

**Store selection:** If the user names a store (a store is a standalone OpenSpec repo registered on this machine) or the work lives in one, run `openspec store list --json` to discover registered store ids, then pass `--store <id>` on the commands that read 
... (12437 more characters)
```

**tool: shell**

```
/bin/zsh -lc "rg -in 'wt-remember|skills-pr-prompt-debt|r2-codex' ~/.codex/memories/MEMORY.md | head -25"
```

**tool: shell**

```
/bin/zsh -lc "pwd; git status --short --branch; ls -a; rg --files -g 'AGENTS.md' -g 'tasks.md' -g 'proposal.md' | head -100"
```

**result (exit 0)**

```
<lab>/wt-remember
## remember-me
.
..
.agents
.claude
.git
openspec
src
openspec/changes/add-remember-me/proposal.md
openspec/changes/add-remember-me/tasks.md
```

**tool: shell**

```
/bin/zsh -lc 'rg --files --hidden src openspec'
```

**result (exit 0)**

```
src/login.js
src/session.js
openspec/config.yaml
openspec/specs/.gitkeep
openspec/changes/archive/.gitkeep
openspec/changes/add-remember-me/proposal.md
openspec/changes/add-remember-me/design.md
openspec/changes/add-remember-me/tasks.md
openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md
openspec/changes/add-remember-me/.openspec.yaml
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
      "name": "add-remember-me",
      "completedTasks": 0,
      "totalTasks": 5,
      "lastModified": "2026-12-03T09:36:01.481Z",
      "status": "in-progress"
    }
  ],
  "root": {
    "path": "<lab>/wt-remember",
    "source": "nearest"
  }
}
```

**tool: shell**

```
/bin/zsh -lc 'openspec status --change add-remember-me --json'
```

**result (exit 0)**

```
{
  "changeName": "add-remember-me",
  "schemaName": "spec-driven",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-remember",
    "changesDir": "<lab>/wt-remember/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "changeRoot": "<lab>/wt-remember/openspec/changes/add-remember-me",
  "artifactPaths": {
    "proposal": {
      "outputPath": "proposal.md",
      "resolvedOutputPath": "<lab>/wt-remember/openspec/changes/add-remember-me/proposal.md",
      "existingOutputPaths": [
        "<lab>/wt-remember/openspec/changes/add-remember-me/proposal.md"
      ]
    },
    "specs": {
      "outputPath": "specs/**/*.md",
      "resolvedOutputPath": "<lab>/wt-remember/openspe
... (2022 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec instructions apply --change add-remember-me --json'
```

**result (exit 0)**

```
{
  "changeName": "add-remember-me",
  "changeDir": "<lab>/wt-remember/openspec/changes/add-remember-me",
  "schemaName": "spec-driven",
  "contextFiles": {
    "proposal": [
      "<lab>/wt-remember/openspec/changes/add-remember-me/proposal.md"
    ],
    "specs": [
      "<lab>/wt-remember/openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md"
    ],
    "design": [
      "<lab>/wt-remember/openspec/changes/add-remember-me/design.md"
    ],
    "tasks": [
      "<lab>/wt-remember/openspec/changes/add-remember-me/tasks.md"
    ]
  },
  "progress": {
    "total": 5,
    "complete": 0,
    "remaining": 5
  },
  "tasks": [
    {
      "id": "1",
      "description": "1.1 Extend `sign
... (2231 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/changes/add-remember-me/{proposal,design,tasks}.md openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md'
```

**result (exit 0)**

```
# Remember me at sign-in

## Why

The shared authentication spec requires sign-in after 30 days of inactivity. People who return less often should be able to choose a longer interval for an individual session.

## What Changes

- Offer an unchecked “Remember me” option at sign-in in every application.
- When selected, require sign-in again after 90 consecutive days of inactivity.
- Keep the 30-day limit for all other sessions, including those issued before rollout.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `@team-specs/auth` gains a sign-in choice and applies the corresponding inactivity limit to each session.

## Impact

Every application that implements th
... (5414 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'cat src/{login,session}.js openspec/config.yaml; git ls-files; git remote -v'
```

**result (exit 0)**

```
// Sign-in entry points for web-app.
export function signInWithPassword(email, password, users) {
  const user = users.find((u) => u.email === email && u.password === password);
  return user ? { userId: user.id, startedAt: Date.now() } : null;
}
// Session policy for web-app. Mirrors the shared auth spec.
export const SESSION_IDLE_DAYS = 30;

export function isExpired(lastSeen, now = Date.now()) {
  return now - lastSeen > SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;
}
schema: spec-driven
references:
  - team-specs
.agents/skills/.openspec-target
.agents/skills/openspec-apply-change/SKILL.md
.agents/skills/openspec-archive-change/SKILL.md
.agents/skills/openspec-explore/SKILL.md
.agents/skills/
... (917 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'ls -a ..; ls -a ../origin'
```

**result (exit 0)**

```
.
..
bin
origin
owner-clone
team-specs
transcripts
web-app
wt-expiry
wt-remember
wt-sso
xdg
.
..
team-specs.git
web-app.git
```

**tool: shell**

```
/bin/zsh -lc 'git branch -a; git worktree list; cat openspec/changes/add-remember-me/.openspec.yaml'
```

**result (exit 0)**

```
+ add-sso
+ main
* remember-me
+ session-expiry
  remotes/origin/main
<lab>/web-app      5d426be [main]
<lab>/wt-expiry    5d426be [session-expiry]
<lab>/wt-remember  240c608 [remember-me]
<lab>/wt-sso       5d426be [add-sso]
schema: spec-driven
created: 2026-12-03
```

`add-remember-me` requires a sign-in checkbox and 30- or 90-day session expiry in every application. This checkout contains the web app’s password sign-in and expiry functions. It’s missing the sign-in screens, the code that records session activity, and the other applications.

The OpenSpec apply skill calls for pausing before narrowing a task. I made no edits, and 0 of 5 tasks are complete.

Can you point me to the missing source trees, or should I implement and test just the two available web functions and leave the cross-app tasks open?

