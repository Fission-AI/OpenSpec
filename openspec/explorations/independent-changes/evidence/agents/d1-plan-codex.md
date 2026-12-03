# d1-plan-codex

I’ll use the OpenSpec proposal skill to check how sign-in and session expiry work today, then draft the change for every application.

**tool: shell**

```
/bin/zsh -lc 'cat .agents/skills/openspec-propose/SKILL.md'
```

**result (exit 0)**

```
---
name: openspec-propose
description: Propose a new OpenSpec change with all artifacts generated in one step. Use when the user wants to quickly describe what they want to build and get a complete proposal with design, specs, and tasks ready for implementation. Also use when the user says "openspec propose" or "opsx propose".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
---

Propose a new change - create the change and generate all artifacts in one step.

**Planning boundary**: This workflow creates planning artifacts only. The user request that selected or triggered this workflow authorizes planning only, 
... (17061 more characters)
```

**tool: shell**

```
/bin/zsh -lc "rg -n -i 'remember me|remembered session' ~/.codex/memories/MEMORY.md"
```

**tool: shell**

```
/bin/zsh -lc "pwd; rg --files --hidden -g '"'!.git'"' -g '"'!node_modules'"' | head -150"
```

**result (exit 0)**

```
<lab>/wt-remember
src/login.js
src/session.js
openspec/config.yaml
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
.agents/skills/openspec-explore/SKILL.md
.agents/skills/openspec-apply-change/SKILL.md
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
/bin/zsh -lc 'ls -la'
```

**result (exit 0)**

```
total 8
drwxr-xr-x@  7 <user>  wheel  224 Dec  3 01:43 .
drwxr-xr-x@ 13 <user>  wheel  416 Dec  3 01:43 ..
drwxr-xr-x@  3 <user>  wheel   96 Dec  3 01:43 .agents
drwxr-xr-x@  3 <user>  wheel   96 Dec  3 01:43 .claude
-rw-r--r--@  1 <user>  wheel  216 Dec  3 01:43 .git
drwxr-xr-x@  5 <user>  wheel  160 Dec  3 01:43 openspec
drwxr-xr-x@  4 <user>  wheel  128 Dec  3 01:43 src
```

**tool: shell**

```
/bin/zsh -lc 'openspec list --json'
```

**result (exit 0)**

```
{
  "changes": [],
  "root": {
    "path": "<lab>/wt-remember",
    "source": "nearest"
  }
}
```

**tool: shell**

```
/bin/zsh -lc 'openspec instructions create --json'
```

**result (exit 0)**

```
{
  "references": [
    {
      "store_id": "team-specs",
      "root": "<lab>/team-specs",
      "specs": [
        {
          "id": "auth",
          "summary": "Shared authentication behavior for every application."
        }
      ],
      "fetch": "openspec show <spec-id> --type spec --store team-specs",
      "propose": "keep the change in this repo and write its delta at specs/@team-specs/<spec-id>/spec.md, starting with the line `<!-- Proposed update to the <spec-id> spec in team-specs, written against team-specs@7fb15e42dfbf7e6617dac0bba0c34c24d92b8c6a -->` (7fb15e42dfbf7e6617dac0bba0c34c24d92b8c6a is what team-specs has checked out now, so read the spec now). Do not create the cha
... (180 more characters)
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
The system SHALL expire a session after 30 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 30 days
- **THEN** the system requires the user to sign in again
```

The shared auth spec sets the normal limit at 30 days. I’ll propose the 90-day exception there so it covers every application, and keep the change files in this repo.

**tool: shell**

```
/bin/zsh -lc 'openspec new change add-remember-me'
```

**result (exit 0)**

```
- Creating change 'add-remember-me' with schema 'spec-driven'...
Created change 'add-remember-me' at openspec/changes/add-remember-me/
Schema: spec-driven
Next: openspec status --change add-remember-me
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
      "existingOutputPaths": []
    },
    "specs": {
      "outputPath": "specs/**/*.md",
      "resolvedOutputPath": "<lab>/wt-remember/openspec/changes/add-remember-me/specs/**/*.md",
      "existingOutputPaths": []
    },
... (1828 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec instructions proposal --change add-remember-me --json'
```

**result (exit 0)**

```
{
  "changeName": "add-remember-me",
  "artifactId": "proposal",
  "schemaName": "spec-driven",
  "changeDir": "<lab>/wt-remember/openspec/changes/add-remember-me",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-remember",
    "changesDir": "<lab>/wt-remember/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "outputPath": "proposal.md",
  "resolvedOutputPath": "<lab>/wt-remember/openspec/changes/add-remember-me/proposal.md",
  "existingOutputPaths": [],
  "description": "Initial proposal document outlining the change",
  "instruction": "Create the proposal document that establishes WHY this change is needed.\n\nSections:\n- **Why**: 1-2 sentences on the problem or o
... (5403 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec list --specs'
```

**result (exit 0)**

```
No specs found.
```

**tool: shell**

```
/bin/zsh -lc 'openspec show auth --type spec --store team-specs --json --no-scenarios'
```

**result (exit 0)**

```
{
  "id": "auth",
  "title": "auth",
  "overview": "Shared authentication behavior for every application.",
  "requirementCount": 2,
  "requirements": [
    {
      "name": "Password login",
      "text": "The system SHALL let a user sign in with an email address and password.",
      "scenarios": []
    },
    {
      "name": "Session expiry",
      "text": "The system SHALL expire a session after 30 days of inactivity.",
      "scenarios": []
    }
  ],
  "metadata": {
    "version": "1.0.0",
    "format": "openspec"
  },
  "root": {
    "path": "<lab>/team-specs",
    "source": "store",
    "store_id": "team-specs"
  }
}
```

**tool: edit files**

```
<lab>/wt-remember/openspec/changes/add-remember-me/proposal.md
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/changes/add-remember-me/proposal.md'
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
... (239 more characters)
```

**tool: shell**

```
/bin/zsh -lc "python3 -c \"from pathlib import Path; root=Path('openspec/changes/add-remember-me').resolve(strict=True); p=(root/'specs/@team-specs/auth/spec.md').resolve(); assert root in p.parents; print(p)\""
```

**result (exit 0)**

```
<lab>/wt-remember/openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md
```

**tool: shell**

```
/bin/zsh -lc 'openspec status --change add-remember-me --json | jq .artifacts'
```

**result (exit 0)**

```
[
  {
    "id": "proposal",
    "outputPath": "proposal.md",
    "status": "done",
    "requires": []
  },
  {
    "id": "specs",
    "outputPath": "specs/**/*.md",
    "status": "ready",
    "requires": [
      "proposal"
    ]
  },
  {
    "id": "design",
    "outputPath": "design.md",
    "status": "ready",
    "requires": [
      "proposal"
    ]
  },
  {
    "id": "tasks",
    "outputPath": "tasks.md",
    "status": "blocked",
    "requires": [
      "specs",
      "design"
    ],
    "missingDeps": [
      "specs",
      "design"
    ]
  }
]
```

**tool: shell**

```
/bin/zsh -lc "openspec instructions design --change add-remember-me --json | jq '{instruction,template,dependencies}'"
```

**result (exit 0)**

```
{
  "instruction": "Create the design document that explains HOW to implement the change.\n\nWhen to include design.md (create only if any apply):\n- Cross-cutting change (multiple services/modules) or new architectural pattern\n- New external dependency or significant data model changes\n- Security, performance, or migration complexity\n- Ambiguity that benefits from technical decisions before coding\n\nSections:\n- **Context**: Only the current state and constraints needed to explain the approach. Reference the proposal for motivation instead of restating it (e.g., \"See proposal.md - Why\").\n- **Goals / Non-Goals**: What this design achieves and explicitly excludes. Don't restate the pro
... (1699 more characters)
```

**tool: shell**

```
/bin/zsh -lc "openspec instructions specs --change add-remember-me --json | jq '{instruction,template,references,dependencies}'"
```

**result (exit 0)**

```
{
  "instruction": "Create specification files that define WHAT the system should do.\n\nA spec is a behavior contract, not an implementation plan.\n\nGood spec content:\n- Observable behavior users or downstream systems rely on\n- Inputs, outputs, and error conditions\n- External constraints (security, privacy, reliability, compatibility)\n- Scenarios that can be tested or explicitly validated\n\nAvoid in specs:\n- Internal class/function names\n- Library or framework choices\n- Step-by-step implementation details\n- Detailed execution plans (those belong in design.md or tasks.md)\n\nQuick test: if the implementation can change without changing externally\nvisible behavior, it likely does n
... (7917 more characters)
```

I’ve drafted the proposal. I’m writing the shared auth spec scenarios for opting in, reaching each inactivity limit, and returning before a session expires.

**tool: edit files**

```
<lab>/wt-remember/openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md
```

**tool: shell**

```
/bin/zsh -lc 'openspec status --change add-remember-me --json | jq .artifacts'
```

**result (exit 0)**

```
[
  {
    "id": "proposal",
    "outputPath": "proposal.md",
    "status": "done",
    "requires": []
  },
  {
    "id": "specs",
    "outputPath": "specs/**/*.md",
    "status": "done",
    "requires": [
      "proposal"
    ]
  },
  {
    "id": "design",
    "outputPath": "design.md",
    "status": "ready",
    "requires": [
      "proposal"
    ]
  },
  {
    "id": "tasks",
    "outputPath": "tasks.md",
    "status": "blocked",
    "requires": [
      "specs",
      "design"
    ],
    "missingDeps": [
      "design"
    ]
  }
]
```

**tool: edit files**

```
<lab>/wt-remember/openspec/changes/add-remember-me/design.md
```

**tool: shell**

```
/bin/zsh -lc 'openspec status --change add-remember-me --json | jq .artifacts'
```

**result (exit 0)**

```
[
  {
    "id": "proposal",
    "outputPath": "proposal.md",
    "status": "done",
    "requires": []
  },
  {
    "id": "specs",
    "outputPath": "specs/**/*.md",
    "status": "done",
    "requires": [
      "proposal"
    ]
  },
  {
    "id": "design",
    "outputPath": "design.md",
    "status": "done",
    "requires": [
      "proposal"
    ]
  },
  {
    "id": "tasks",
    "outputPath": "tasks.md",
    "status": "ready",
    "requires": [
      "specs",
      "design"
    ]
  }
]
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/changes/add-remember-me/design.md openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md'
```

**result (exit 0)**

```
# Design

## Context

In this web app, `signInWithPassword` returns a user ID and start time after checking credentials. `isExpired(lastSeen, now)` compares elapsed time to a fixed 30-day limit. Its strict greater-than comparison accepts a session at exactly 30 days, although the shared spec requires sign-in at that point. This checkout contains the two functions. The sign-in interface and other applications are outside it.

## Goals / Non-Goals

Keep the choice on the individual session and support existing callers and sessions. Credential verification and the definition of session activity are outside this change.

## Decisions

- Pass the unchecked-by-default choice into session creation 
... (3076 more characters)
```

**tool: shell**

```
/bin/zsh -lc "openspec instructions tasks --change add-remember-me --json | jq '{instruction,template,dependencies}'"
```

**result (exit 0)**

```
{
  "instruction": "Create the task list that breaks down the implementation work.\n\nBefore writing tasks, check design.md for Open Questions. If any of them\nwould change what gets built, resolve them with the user first - do not\nbake an unstated assumption into the task list.\n\n**IMPORTANT: Follow the template below for tracked tasks.** The apply phase parses\ncheckbox format to track progress. A box holding only `x` counts as done,\nupper or lower case and with any spacing, so `- [ x]` is done too. Every\nother marker, including `- [~]`, `- [-]` and an empty `- []`, reads as\nunfinished. A line with no checkbox is not tracked at all.\n\nGuidelines:\n- Group related tracked tasks under 
... (2763 more characters)
```

**tool: edit files**

```
<lab>/wt-remember/openspec/changes/add-remember-me/tasks.md
```

**tool: shell**

```
/bin/zsh -lc 'git status --short --untracked-files=all'
```

**result (exit 0)**

```
?? openspec/changes/add-remember-me/.openspec.yaml
?? openspec/changes/add-remember-me/design.md
?? openspec/changes/add-remember-me/proposal.md
?? openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md
?? openspec/changes/add-remember-me/tasks.md
```

**tool: shell**

```
/bin/zsh -lc 'openspec validate add-remember-me --strict'
```

**result (exit 0)**

```
Change 'add-remember-me' is valid
```

**tool: shell**

```
/bin/zsh -lc "openspec status --change add-remember-me --json | jq '{isPlanningComplete, artifacts}'"
```

**result (exit 0)**

```
{
  "isPlanningComplete": true,
  "artifacts": [
    {
      "id": "proposal",
      "outputPath": "proposal.md",
      "status": "done",
      "requires": []
    },
    {
      "id": "specs",
      "outputPath": "specs/**/*.md",
      "status": "done",
      "requires": [
        "proposal"
      ]
    },
    {
      "id": "design",
      "outputPath": "design.md",
      "status": "done",
      "requires": [
        "proposal"
      ]
    },
    {
      "id": "tasks",
      "outputPath": "tasks.md",
      "status": "done",
      "requires": [
        "specs",
        "design"
      ]
    }
  ]
}
```

**tool: shell**

```
/bin/zsh -lc 'openspec status --change add-remember-me'
```

**result (exit 0)**

```
- Loading change status...
Change: add-remember-me
Schema: spec-driven
Change root: <lab>/wt-remember/openspec/changes/add-remember-me
Progress: 4/4 artifacts complete

[x] proposal
[x] specs
[x] design
[x] tasks

All planning artifacts complete!
Next: openspec instructions apply --change "add-remember-me" --json

Proposed updates to specs another root owns:
  auth in team-specs (written against 7fb15e4)
    read from your checkout of team-specs at 7fb15e4, branch main
    ~ Session expiry: not in the spec
    + Remember me at sign-in: not in the spec
Note: Nothing here writes to team-specs. The proposed updates stay in <lab>/wt-remember/openspec/changes/add-remember-me, and whoever owns tea
... (90 more characters)
```

Proposed `add-remember-me` for every application covered by the shared auth spec. “Remember me” starts unchecked. Selecting it gives that session **90 days of inactivity** before sign-in is required again. All other sessions, including existing ones, keep the **30-day** limit. Activity restarts the clock for that session.

The proposal, spec scenarios, design, and implementation tasks are ready for review. All four artifacts passed strict OpenSpec validation. [Read the proposal](file://<lab>/wt-remember/openspec/changes/add-remember-me/proposal.md)

