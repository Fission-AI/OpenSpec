# d1-plan-codex-first-run

I’ll use the OpenSpec proposal skill and check the existing sign-in requirements so the change fits how sessions work today.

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
... (16734 more characters)
```

**tool: shell**

```
/bin/zsh -lc "rg -in 'remember me|session inactivity' ~/.codex/memories/MEMORY.md"
```

**tool: shell**

```
/bin/zsh -lc "pwd; rg --files --hidden -g '"'!.git'"' -g '"'!node_modules'"' | head -160"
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
/bin/zsh -lc 'cat openspec/config.yaml src/login.js src/session.js; git status --short --branch; git ls-files'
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
## remember-me
.agents/skills/.openspec-target
.agents/skills/openspec-apply-change/SKILL.md
.agents/skills/openspec-archive-change/SKILL.md
.agents/skills/openspec-explore/SKILL.md

... (611 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec instructions create --json'
```

**result (exit 1)**

```
{
  "status": [
    {
      "severity": "error",
      "code": "change_error",
      "message": "No changes found. Create one with: openspec new change <name>"
    }
  ]
}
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
/bin/zsh -lc 'openspec --help; cat .agents/skills/openspec/references/answers.md'
```

**result (exit 0)**

```
Usage: openspec [options] [command]

AI-native system for spec-driven development

Options:
  -V, --version                      output the version number
  --no-color                         Disable color output
  -h, --help                         display help for command

Commands:
  init [options] [path]              Initialize OpenSpec in your project
  update [options] [path]            Update OpenSpec instruction files
  list [options]                     List items (changes by default). Use
                                     --specs to list specs.
  view [options]                     Display an interactive dashboard of specs
                                     and changes
  change
... (4761 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec context --json'
```

**result (exit 0)**

```
{
  "root": {
    "path": "<lab>/wt-remember",
    "source": "nearest",
    "role": "openspec_root"
  },
  "members": [
    {
      "role": "referenced_store",
      "id": "team-specs",
      "status": [
        {
          "severity": "warning",
          "code": "reference_unresolved",
          "message": "Referenced store 'team-specs' is not registered on this machine.",
          "target": "references",
          "fix": "Get a checkout from a teammate and run: openspec store register <path> --id team-specs"
        }
      ]
    }
  ],
  "status": []
}
```

**tool: shell**

```
/bin/zsh -lc 'openspec store list --json'
```

**result (exit 0)**

```
{
  "stores": [
    {
      "id": "<redacted>",
      "root": "~/openspec/<redacted>"
    }
  ],
  "status": []
}
```

**tool: shell**

```
/bin/zsh -lc 'ls -la ..; git remote -v'
```

**result (exit 0)**

```
total 0
drwxr-xr-x@ 12 <user>  wheel   384 Dec  3 01:34 .
drwx------@ 82 <user>  wheel  2624 Dec  3 01:34 ..
drwxr-xr-x@  3 <user>  wheel    96 Dec  3 01:34 bin
drwxr-xr-x@  4 <user>  wheel   128 Dec  3 01:34 origin
drwxr-xr-x@  7 <user>  wheel   224 Dec  3 01:34 owner-clone
drwxr-xr-x@  5 <user>  wheel   160 Dec  3 01:34 team-specs
drwxr-xr-x@  4 <user>  wheel   128 Dec  3 01:34 transcripts
drwxr-xr-x@  7 <user>  wheel   224 Dec  3 01:34 web-app
drwxr-xr-x@  7 <user>  wheel   224 Dec  3 01:34 wt-expiry
drwxr-xr-x@  7 <user>  wheel   224 Dec  3 01:34 wt-remember
drwxr-xr-x@  7 <user>  wheel   224 Dec  3 01:34 wt-sso
drwxr-xr-x@  3 <user>  wheel    96 Dec  3 01:34 xdg
origin	<lab>/origin/web-
... (54 more characters)
```

**tool: shell**

```
/bin/zsh -lc "openspec store --help; rg --files --hidden .. -g '"'!**/.git/**'"' -g '*store*.yaml' -g '*store*.yml' -g 'spec.md' | head -80"
```

**result (exit 0)**

```
Usage: openspec store [options] [command]

Create and manage stores - standalone OpenSpec repos you register on this
machine

Options:
  -h, --help                 display help for command

Commands:
  setup [options] [id]       Create and register a local store
  register [options] [path]  Register an existing local store
  unregister [options] <id>  Forget a local store registration without deleting
                             files
  remove [options] <id>      Forget a local store registration and delete its
                             local folder
  list|ls [options]          List locally registered stores
  doctor [options] [id]      Check local store registration and metadata
../owne
... (160 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'cat ../team-specs/.openspec-store/store.yaml ../team-specs/openspec/specs/auth/spec.md; ls -la ../bin; rg --files --hidden ../xdg'
```

**result (exit 0)**

```
version: 1
id: team-specs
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
total 8
drwxr-xr-x@  3 <user>  wheel   96 Dec  3 01:34 .
drwxr-xr-x@ 12 <user>  wheel  384 Dec  3 01:34 ..
-r
... (130 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'git -C ../team-specs status -sb; git -C ../team-specs remote -v; rg --files ../team-specs/openspec'
```

**result (exit 0)**

```
## main...origin/main
origin	<lab>/origin/team-specs.git (fetch)
origin	<lab>/origin/team-specs.git (push)
../team-specs/openspec/config.yaml
../team-specs/openspec/specs/auth/spec.md
```

**tool: shell**

```
/bin/zsh -lc 'cat ../bin/openspec ../xdg/data/openspec/stores/registry.yaml ../team-specs/openspec/config.yaml'
```

**result (exit 0)**

```
#!/bin/sh
export XDG_CONFIG_HOME="<lab>/xdg/config" XDG_DATA_HOME="<lab>/xdg/data" OPENSPEC_TELEMETRY=0 DO_NOT_TRACK=1 NO_COLOR=1
exec node "~/fission/repos/openspec/.claude/worktrees/skills-pr-prompt-debt-6c586c/bin/openspec.js" "$@"
version: 1
stores:
  team-specs:
    backend:
      type: git
      local_path: <lab>/team-specs
schema: spec-driven

# Project context (optional)
# Add only constraints that should guide OpenSpec artifacts and workflows.
# Include constraints an agent cannot infer by reading the code.
# Keep general project documentation and discoverable codebase facts out.
# Example:
#   context: |
#     Designs and tasks must cover Windows, macOS, and Linux
#     Write all a
... (629 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec new change --help; cat .agents/skills/openspec/references/where-things-stand.md | head -90'
```

**result (exit 0)**

```
Usage: openspec new change [options] <name>

Create a new change directory

Options:
  --description <text>  Description to add to README.md
  --goal <text>         Optional goal metadata to store with the change
  --schema <name>       Workflow schema to use (default: spec-driven)
  --json                Output as JSON
  --store <id>          Store id to use as the OpenSpec root (a store is a
                        standalone OpenSpec repo you've registered)
  -h, --help            display help for command
# Where things stand

Use this when the user asks where things stand or what to do next. Look before you answer:

- `openspec list --json` lists the changes in progress.
- `openspec stat
... (466 more characters)
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec store list --json'
```

**result (exit 0)**

```
{
  "stores": [
    {
      "id": "team-specs",
      "root": "<lab>/team-specs"
    }
  ],
  "status": []
}
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec instructions create --json --store team-specs'
```

**result (exit 0)**

```
{
  "root": {
    "path": "<lab>/team-specs",
    "source": "store",
    "store_id": "team-specs"
  }
}
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec list --json --store team-specs; ../bin/openspec context --json'
```

**result (exit 0)**

```
{
  "changes": [],
  "root": {
    "path": "<lab>/team-specs",
    "source": "store",
    "store_id": "team-specs"
  }
}
{
  "root": {
    "path": "<lab>/wt-remember",
    "source": "nearest",
    "role": "openspec_root"
  },
  "members": [
    {
      "role": "referenced_store",
      "id": "team-specs",
      "path": "<lab>/team-specs",
      "fetch": "openspec show <spec-id> --type spec --store team-specs",
      "status": []
    }
  ],
  "status": []
}
```

The shared `auth` spec sets a 30-day inactivity limit for every application. I’ll put the proposal in `team-specs`, where that rule lives, and make the 90-day limit apply only to the session created when someone selects “Remember me.”

**tool: shell**

```
/bin/zsh -lc '../bin/openspec new change add-remember-me --store team-specs'
```

**result (exit 0)**

```
Using OpenSpec root: team-specs (<lab>/team-specs)
- Creating change 'add-remember-me' with schema 'spec-driven'...
Created change 'add-remember-me' at <lab>/team-specs/openspec/changes/add-remember-me/
Schema: spec-driven
Next: openspec status --change add-remember-me --store team-specs
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec show auth --type spec --store team-specs --json'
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
      "scenarios": [
        {
          "name": "Valid credentials",
          "rawText": "- **WHEN** a user submits a valid email and password\n- **THEN** the system creates a session"
        }
      ]
    },
    {
      "name": "Session expiry",
      "text": "The system SHALL expire a session after 30 days of inactivity.",
      "scenarios": [
        {
          "name": "Idle session",
          "rawText": "- *
... (303 more characters)
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec status --change add-remember-me --store team-specs --json'
```

**result (exit 0)**

```
{
  "changeName": "add-remember-me",
  "schemaName": "spec-driven",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/team-specs",
    "changesDir": "<lab>/team-specs/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "changeRoot": "<lab>/team-specs/openspec/changes/add-remember-me",
  "artifactPaths": {
    "proposal": {
      "outputPath": "proposal.md",
      "resolvedOutputPath": "<lab>/team-specs/openspec/changes/add-remember-me/proposal.md",
      "existingOutputPaths": []
    },
    "specs": {
      "outputPath": "specs/**/*.md",
      "resolvedOutputPath": "<lab>/team-specs/openspec/changes/add-remember-me/specs/**/*.md",
      "existingOutputPaths": []
    },
    
... (1995 more characters)
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec instructions proposal --change add-remember-me --store team-specs --json'
```

**result (exit 0)**

```
{
  "changeName": "add-remember-me",
  "artifactId": "proposal",
  "schemaName": "spec-driven",
  "changeDir": "<lab>/team-specs/openspec/changes/add-remember-me",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/team-specs",
    "changesDir": "<lab>/team-specs/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "outputPath": "proposal.md",
  "resolvedOutputPath": "<lab>/team-specs/openspec/changes/add-remember-me/proposal.md",
  "existingOutputPaths": [],
  "description": "Initial proposal document outlining the change",
  "instruction": "Create the proposal document that establishes WHY this change is needed.\n\nSections:\n- **Why**: 1-2 sentences on the problem or oppor
... (4622 more characters)
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec list --specs --store team-specs'
```

**result (exit 0)**

```
Using OpenSpec root: team-specs (<lab>/team-specs)
Specs:
  auth     requirements 2
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec show auth --type spec --store team-specs'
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

**tool: shell**

```
/bin/zsh -lc '../bin/openspec show auth --type spec --json --no-scenarios --store team-specs'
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
<lab>/team-specs/openspec/changes/add-remember-me/proposal.md
```

**tool: shell**

```
/bin/zsh -lc 'cat ../team-specs/openspec/changes/add-remember-me/proposal.md'
```

**result (exit 0)**

```
# Remember me at sign-in

## Why

Every application currently requires sign-in after 30 days of inactivity. People who return less often should be able to choose a longer interval for an individual session.

## What Changes

- Offer an unchecked “Remember me” option at sign-in in every application.
- When selected, require sign-in again after 90 consecutive days of inactivity.
- Keep the 30-day limit for all other sessions, including those issued before rollout.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `auth` gains a sign-in choice and applies the corresponding inactivity limit to each session.

## Impact

Every application that implements the shared authen
... (180 more characters)
```

**tool: shell**

```
/bin/zsh -lc "../bin/openspec instructions design --change add-remember-me --store team-specs --json | jq '{instruction,template,rules,context,resolvedOutputPath}'"
```

**result (exit 0)**

```
{
  "instruction": "Create the design document that explains HOW to implement the change.\n\nWhen to include design.md (create only if any apply):\n- Cross-cutting change (multiple services/modules) or new architectural pattern\n- New external dependency or significant data model changes\n- Security, performance, or migration complexity\n- Ambiguity that benefits from technical decisions before coding\n\nSections:\n- **Context**: Only the current state and constraints needed to explain the approach. Reference the proposal for motivation instead of restating it (e.g., \"See proposal.md - Why\").\n- **Goals / Non-Goals**: What this design achieves and explicitly excludes. Don't restate the pro
... (1642 more characters)
```

**tool: shell**

```
/bin/zsh -lc "../bin/openspec instructions specs --change add-remember-me --store team-specs --json | jq '{instruction,template,rules,context,resolvedOutputPath}'"
```

**result (exit 0)**

```
{
  "instruction": "Create specification files that define WHAT the system should do.\n\nA spec is a behavior contract, not an implementation plan.\n\nGood spec content:\n- Observable behavior users or downstream systems rely on\n- Inputs, outputs, and error conditions\n- External constraints (security, privacy, reliability, compatibility)\n- Scenarios that can be tested or explicitly validated\n\nAvoid in specs:\n- Internal class/function names\n- Library or framework choices\n- Step-by-step implementation details\n- Detailed execution plans (those belong in design.md or tasks.md)\n\nQuick test: if the implementation can change without changing externally\nvisible behavior, it likely does n
... (7060 more characters)
```

**tool: shell**

```
/bin/zsh -lc "../bin/openspec status --change add-remember-me --store team-specs --json | jq '.artifacts'"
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

I found OpenSpec’s workflow for proposing changes to a referenced spec. I’ll keep the proposal in this web-app worktree and target `team-specs/auth` from it. That lets you review the cross-application policy before changing the shared store.

**tool: shell**

```
/bin/zsh -lc 'test ! -e openspec/changes/add-remember-me && mv ../team-specs/openspec/changes/add-remember-me openspec/changes/'
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec instructions create --json'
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
      "propose": "keep the change in this repo and write its delta at specs/@team-specs/<spec-id>/spec.md, starting with the line `<!-- Proposed update to the <spec-id> spec in team-specs, written against team-specs@90a33411d2cd594b9ed9fbe0a471aa8ebf21f14d -->` (90a33411d2cd594b9ed9fbe0a471aa8ebf21f14d is what team-specs has checked out now, so read the spec now). Do not create the cha
... (180 more characters)
```

**tool: shell**

```
/bin/zsh -lc "../bin/openspec instructions proposal --change add-remember-me --json | jq '{instruction,context,rules}'"
```

**result (exit 0)**

```
{
  "instruction": "Create the proposal document that establishes WHY this change is needed.\n\nSections:\n- **Why**: 1-2 sentences on the problem or opportunity. What problem does this solve? Why now?\n- **What Changes**: Bullet list of changes. Be specific about new capabilities, modifications, or removals. Mark breaking changes with **BREAKING**.\n- **Capabilities**: Identify which specs will be created or modified:\n  - **New Capabilities**: List capabilities being introduced. Each becomes a new `specs/<capability-path>/spec.md`. Name each capability for a durable system behavior (for example, `user-auth`), not the work in this change (for example, `add-login-endpoint`). Choose a cohesiv
... (2424 more characters)
```

**tool: shell**

```
/bin/zsh -lc "../bin/openspec instructions specs --change add-remember-me --json | jq '{instruction,context,rules,resolvedOutputPath}'"
```

**result (exit 0)**

```
{
  "instruction": "Create specification files that define WHAT the system should do.\n\nA spec is a behavior contract, not an implementation plan.\n\nGood spec content:\n- Observable behavior users or downstream systems rely on\n- Inputs, outputs, and error conditions\n- External constraints (security, privacy, reliability, compatibility)\n- Scenarios that can be tested or explicitly validated\n\nAvoid in specs:\n- Internal class/function names\n- Library or framework choices\n- Step-by-step implementation details\n- Detailed execution plans (those belong in design.md or tasks.md)\n\nQuick test: if the implementation can change without changing externally\nvisible behavior, it likely does n
... (6656 more characters)
```

**tool: shell**

```
/bin/zsh -lc "../bin/openspec list --specs; ../bin/openspec status --change add-remember-me --json | jq '{changeRoot,artifacts}'"
```

**result (exit 0)**

```
No specs found.
{
  "changeRoot": "<lab>/wt-remember/openspec/changes/add-remember-me",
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
      
... (30 more characters)
```

**tool: edit files**

```
<lab>/wt-remember/openspec/changes/add-remember-me/proposal.md
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/changes/add-remember-me/proposal.md; cat openspec/changes/add-remember-me/.openspec.yaml'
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
... (235 more characters)
```

**tool: shell**

```
/bin/zsh -lc "python3 -c \"from pathlib import Path; r=Path('openspec/changes/add-remember-me').resolve(); p=(r/'specs/@team-specs/auth/spec.md').resolve(); assert p.is_relative_to(r) and not p.exists()\""
```

**tool: shell**

```
/bin/zsh -lc "../bin/openspec instructions design --change add-remember-me --json | jq '{resolvedOutputPath,instruction}'"
```

**result (exit 0)**

```
{
  "resolvedOutputPath": "<lab>/wt-remember/openspec/changes/add-remember-me/design.md",
  "instruction": "Create the design document that explains HOW to implement the change.\n\nWhen to include design.md (create only if any apply):\n- Cross-cutting change (multiple services/modules) or new architectural pattern\n- New external dependency or significant data model changes\n- Security, performance, or migration complexity\n- Ambiguity that benefits from technical decisions before coding\n\nSections:\n- **Context**: Only the current state and constraints needed to explain the approach. Reference the proposal for motivation instead of restating it (e.g., \"See proposal.md - Why\").\n- **Goals
... (1151 more characters)
```

I’m writing the `@team-specs/auth` scenarios for remembered sessions, ordinary sessions, and activity just before expiry.

**tool: edit files**

```
<lab>/wt-remember/openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md
```

**tool: shell**

```
/bin/zsh -lc "../bin/openspec status --change add-remember-me --json | jq '.artifacts[] | {id,status}'"
```

**result (exit 0)**

```
{
  "id": "proposal",
  "status": "done"
}
{
  "id": "specs",
  "status": "done"
}
{
  "id": "design",
  "status": "ready"
}
{
  "id": "tasks",
  "status": "blocked"
}
```

**tool: edit files**

```
<lab>/wt-remember/openspec/changes/add-remember-me/design.md
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/changes/add-remember-me/{design.md,specs/@team-specs/auth/spec.md}'
```

**result (exit 0)**

```
# Design

## Context

The web app's `src/login.js` returns a user ID and start time after successful password sign-in. In `src/session.js`, `isExpired(lastSeen, now)` compares elapsed time with a single 30-day constant. Its strict greater-than comparison accepts a session at exactly 30 days, although the shared spec requires sign-in at that point. This checkout contains neither sign-in screens nor the other applications' implementations.

## Goals / Non-Goals

Keep the timeout decision with the session validator in each application. Account preferences and credential storage are outside the scope of this change.

## Decisions

- Record a boolean on the issued session when the user opts in. A
... (3168 more characters)
```

**tool: shell**

```
/bin/zsh -lc "../bin/openspec instructions tasks --change add-remember-me --json | jq '{instruction,template,resolvedOutputPath}'"
```

**result (exit 0)**

```
{
  "instruction": "Create the task list that breaks down the implementation work.\n\nBefore writing tasks, check design.md for Open Questions. If any of them\nwould change what gets built, resolve them with the user first - do not\nbake an unstated assumption into the task list.\n\n**IMPORTANT: Follow the template below for tracked tasks.** The apply phase parses\ncheckbox format to track progress. A box holding only `x` counts as done,\nupper or lower case and with any spacing, so `- [ x]` is done too. Every\nother marker, including `- [~]`, `- [-]` and an empty `- []`, reads as\nunfinished. A line with no checkbox is not tracked at all.\n\nGuidelines:\n- Group related tracked tasks under 
... (2520 more characters)
```

**tool: shell**

```
/bin/zsh -lc "../bin/openspec status --change add-remember-me --json | jq '.artifacts[] | {id,status}'"
```

**result (exit 0)**

```
{
  "id": "proposal",
  "status": "done"
}
{
  "id": "specs",
  "status": "done"
}
{
  "id": "design",
  "status": "done"
}
{
  "id": "tasks",
  "status": "ready"
}
```

**tool: edit files**

```
<lab>/wt-remember/openspec/changes/add-remember-me/tasks.md
```

**tool: shell**

```
/bin/zsh -lc 'git status --short; git -C ../team-specs status --short; rg --files --hidden openspec/changes/add-remember-me'
```

**result (exit 0)**

```
?? openspec/changes/add-remember-me/
openspec/changes/add-remember-me/proposal.md
openspec/changes/add-remember-me/design.md
openspec/changes/add-remember-me/tasks.md
openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md
openspec/changes/add-remember-me/.openspec.yaml
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec validate add-remember-me --strict'
```

**result (exit 0)**

```
Change 'add-remember-me' is valid
```

**tool: shell**

```
/bin/zsh -lc '../bin/openspec status --change add-remember-me'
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
  auth in team-specs (written against 90a3341)
    read from your checkout of team-specs at 90a3341, branch main
    ~ Session expiry: not in the spec
    + Remember me at sign-in: not in the spec
Note: Nothing here writes to team-specs. The proposed updates stay in <lab>/wt-remember/openspec/changes/add-remember-me, and whoever owns tea
... (90 more characters)
```

Created the [Remember me proposal](<lab>/wt-remember/openspec/changes/add-remember-me/proposal.md) for every application.

“Remember me” starts unchecked. Selecting it gives that session a **90-day inactivity limit**. All other sessions, including existing ones, keep the **30-day limit**. Activity before expiry restarts the timer for that session only.

The proposal, shared `auth` spec update, design, and implementation tasks are ready for review. Strict OpenSpec validation passed.

