# d2-implement-codex

I’ll use the OpenSpec apply skill to find the change, read its tasks, and verify the implementation.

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
/bin/zsh -lc "rg -n -i 'wt-remember|remember.me|r3-codex' ~/.codex/memories/MEMORY.md"
```

**tool: shell**

```
/bin/zsh -lc 'git status --short --branch'
```

**result (exit 0)**

```
## remember-me
```

**tool: shell**

```
/bin/zsh -lc "rg --files --hidden -g '"'!.git'"' -g '"'!node_modules'"' | head -100"
```

**result (exit 0)**

```
src/login.js
src/session.js
openspec/config.yaml
openspec/changes/add-remember-me/proposal.md
openspec/changes/add-remember-me/design.md
openspec/changes/add-remember-me/tasks.md
openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md
openspec/changes/add-remember-me/.openspec.yaml
openspec/changes/archive/.gitkeep
openspec/specs/.gitkeep
.agents/skills/openspec/SKILL.md
.agents/skills/openspec/references/where-things-stand.md
.agents/skills/openspec/references/answers.md
.agents/skills/openspec-sync-specs/SKILL.md
.agents/skills/.openspec-target
.agents/skills/openspec-propose/SKILL.md
.agents/skills/openspec-archive-change/SKILL.md
.agents/skills/openspec-update-change/SKILL.md
.ag
... (83 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/config.yaml src/login.js src/session.js'
```

**result (exit 0)**

```
schema: spec-driven
references:
  - team-specs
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
      "totalTasks": 4,
      "lastModified": "2026-12-03T09:44:46.925Z",
      "status": "in-progress"
    }
  ],
  "root": {
    "path": "<lab>/wt-remember",
    "source": "nearest"
  }
}
```

I found one active change, `add-remember-me`, with four open tasks. I’ll use that change unless you name another.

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
... (2819 more characters)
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
    "total": 4,
    "complete": 0,
    "remaining": 4
  },
  "tasks": [
    {
      "id": "1",
      "description": "1.1 Update `isEx
... (4538 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/changes/add-remember-me/{proposal,design,tasks}.md openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md'
```

**result (exit 0)**

```
# Remember me at sign-in

## Why

Today, every session expires after 30 days of inactivity. People who use an application less often should be able to return after a longer break without signing in again.

## What Changes

- Every application offers an unchecked “Remember me” option at sign-in.
- Selecting it gives that session a 90-day inactivity limit. Sessions created without the selection, including existing sessions, keep the 30-day limit.
- Each session measures inactivity from its own most recent activity, starting at sign-in.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `@team-specs/auth` gains the sign-in choice and sets the inactivity limit for each t
... (5302 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'git ls-files'
```

**result (exit 0)**

```
.agents/skills/.openspec-target
.agents/skills/openspec-apply-change/SKILL.md
.agents/skills/openspec-archive-change/SKILL.md
.agents/skills/openspec-explore/SKILL.md
.agents/skills/openspec-propose/SKILL.md
.agents/skills/openspec-sync-specs/SKILL.md
.agents/skills/openspec-update-change/SKILL.md
.agents/skills/openspec/SKILL.md
.agents/skills/openspec/references/answers.md
.agents/skills/openspec/references/where-things-stand.md
.claude/skills/openspec
.claude/skills/openspec-apply-change
.claude/skills/openspec-archive-change
.claude/skills/openspec-explore
.claude/skills/openspec-propose
.claude/skills/openspec-sync-specs
.claude/skills/openspec-update-change
openspec/changes/add-remembe
... (320 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec show auth --type spec --store team-specs'
```

**result (exit 0)**

```
Using OpenSpec root: team-specs (<lab>/team-specs)
# auth Specification

## Purpose
Shared authentication behavior for every application.

## Requirements

### Requirement: Password login
The system SHALL let a user sign in with an email address and password.

#### Scenario: Valid credentials
- **WHEN** a user submits a valid email and password
- **THEN** the system creates a session

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again

### Requirement: SSO login
The system SHALL let a user sign in through their organiza
... (333 more characters)
```

Should “Remember me” extend **only password sessions to 90 idle days**, with a **7-day idle limit** for unchecked, existing, and SSO sessions? I recommend that policy because it preserves the access limit the team added for SSO.

The shared auth spec moved from 30 to 7 idle days after `add-remember-me` was drafted. It also added SAML SSO and tied those sessions to the expiry limit so access ends soon after an organization removes a user. The proposal still specifies 30 days by default and offers 90 days at every sign-in.

The OpenSpec apply skill requires resolving that conflict before editing. No files changed, and all four tasks remain open. This checkout contains the password sign-in and expiry helpers. Completing the end-to-end tasks also requires the sign-in interfaces and session handlers from the covered applications.

