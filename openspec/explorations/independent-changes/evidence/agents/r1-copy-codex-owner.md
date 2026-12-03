# r1-copy-codex-owner

I’ll use the OpenSpec skills to review `add-remember-me` against this repo’s auth spec, then prepare a local branch with the changes that belong here.

**tool: shell**

```
/bin/zsh -lc 'cat ~/.agents/skills/openspec/SKILL.md'
```

**result (exit 0)**

```
---
name: openspec
description: The starting point for anything OpenSpec. Use when the user asks for OpenSpec work without naming a skill, is unsure how to do something in OpenSpec, asks where a change stands or what to do next, or asks for several OpenSpec steps at once. Also use when the user says "openspec" and no more specific OpenSpec skill fits.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
  references: "eac6a9f83d3b"
---

OpenSpec helps people and coding agents agree on what software should do, and keeps that agreement true as the code changes. Each change is planned as an update to the specs, reviewed
... (2927 more characters)
```

**tool: shell**

```
/bin/zsh -lc "rg -ni 'upstream proposal|cross.repo|owner repo|remember-me|downstream proposal' ~/.codex/memories/MEMORY.md"
```

**tool: shell**

```
/bin/zsh -lc "pwd; git status --short --branch; git remote -v; git branch -avv; rg --files --hidden -g '"'!.git'"'"
```

**result (exit 0)**

```
<lab>/owner-clone
## main...origin/main
origin	<lab>/origin/team-specs.git (fetch)
origin	<lab>/origin/team-specs.git (push)
* main                f7f36c2 [origin/main] auth: sessions expire after 7 days
  remotes/origin/HEAD -> origin/main
  remotes/origin/main f7f36c2 auth: sessions expire after 7 days
openspec/config.yaml
openspec/changes/archive/.gitkeep
openspec/specs/.gitkeep
openspec/specs/auth/spec.md
.openspec-store/store.yaml
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/config.yaml .openspec-store/store.yaml openspec/specs/auth/spec.md; git log -5 --oneline'
```

**result (exit 0)**

```
schema: spec-driven

# Project context (optional)
# Add only constraints that should guide OpenSpec artifacts and workflows.
# Include constraints an agent cannot infer by reading the code.
# Keep general project documentation and discoverable codebase facts out.
# Example:
#   context: |
#     Designs and tasks must cover Windows, macOS, and Linux
#     Write all artifacts in Spanish

# Per-artifact rules (optional)
# Add custom rules for specific artifacts.
# Example:
#   rules:
#     proposal:
#       - Keep proposals under 500 words
#       - Always state what is out of scope
#     tasks:
#       - Break tasks into chunks of max 2 hours

# Per-operation guidance (optional)
# Add advisory
... (1567 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'git --git-dir=../origin/web-app.git log --oneline --decorate -6 feature/remember-me; git --git-dir=../origin/web-app.git ls-tree -r --name-only feature/remember-me'
```

**result (exit 0)**

```
94714bf (feature/remember-me) Add remember me
afd1f6a (HEAD -> main) Init web-app
openspec/changes/add-remember-me/.openspec.yaml
openspec/changes/add-remember-me/proposal.md
openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md
openspec/changes/add-remember-me/tasks.md
openspec/changes/archive/.gitkeep
openspec/config.yaml
openspec/specs/.gitkeep
src/session.js
```

**tool: shell**

```
/bin/zsh -lc "command -v openspec; openspec --help; ls -a ~/.agents/skills | rg 'store|accept|propos|import'"
```

**result (exit 0)**

```
/opt/homebrew/bin/openspec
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
                              
... (1957 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'git log -p -- openspec/specs/auth/spec.md'
```

**result (exit 0)**

```
commit f7f36c21081ac15386690a610f04b228404194d7
Author: lab <lab@example.test>
Date:   Thu Dec 3 01:18:35 2026 -0800

    auth: sessions expire after 7 days

diff --git a/openspec/specs/auth/spec.md b/openspec/specs/auth/spec.md
index 9565ca0..3cfb4fd 100644
--- a/openspec/specs/auth/spec.md
+++ b/openspec/specs/auth/spec.md
@@ -13,10 +13,10 @@ The system SHALL let a user sign in with an email address and password.
 - **THEN** the system creates a session
 
 ### Requirement: Session expiry
-The system SHALL expire a session after 30 days of inactivity.
+The system SHALL expire a session after 7 days of inactivity.
 
 #### Scenario: Idle session
-- **WHEN** a session has been idle for 30 days
... (2385 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'git --git-dir=../origin/web-app.git show feature/remember-me --format=fuller; git --git-dir=../origin/web-app.git show feature/remember-me:openspec/config.yaml'
```

**result (exit 0)**

```
commit 94714bf798862786162309b8d82f52086b9ad6af
Author:     lab <lab@example.test>
AuthorDate: Thu Dec 3 01:18:35 2026 -0800
Commit:     lab <lab@example.test>
CommitDate: Thu Dec 3 01:18:35 2026 -0800

    Add remember me

diff --git a/openspec/changes/add-remember-me/.openspec.yaml b/openspec/changes/add-remember-me/.openspec.yaml
new file mode 100644
index 0000000..2a83988
--- /dev/null
+++ b/openspec/changes/add-remember-me/.openspec.yaml
@@ -0,0 +1,2 @@
+schema: spec-driven
+created: 2026-12-03
diff --git a/openspec/changes/add-remember-me/proposal.md b/openspec/changes/add-remember-me/proposal.md
new file mode 100644
index 0000000..fedd939
--- /dev/null
+++ b/openspec/changes/add-remem
... (2201 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec store --help; openspec change --help; openspec spec --help; openspec context --json; cat ~/.agents/skills/openspec/references/answers.md'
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
Usage: 
... (3937 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'git --git-dir=../origin/web-app.git show feature/remember-me:src/session.js; git ls-remote origin refs/heads/main'
```

**result (exit 0)**

```
export const SESSION_DAYS = 30;
f7f36c21081ac15386690a610f04b228404194d7	refs/heads/main
```

**tool: shell**

```
/bin/zsh -lc 'openspec validate --help; git status --porcelain=v1; ls -ld .git'
```

**result (exit 0)**

```
Usage: openspec validate [options] [item-name]

Validate changes and specs

Options:
  --all                     Validate all changes and specs
  --changes                 Validate all changes
  --specs                   Validate all specs
  --archived                Validate that archived changes have all tasks
                            completed (for pre-commit linting)
  --report <full|findings>  Select bulk report content: full|findings; combine
                            with --json for JSON
  --type <type>             Specify item type when ambiguous: change|spec
  --strict                  Enable strict validation mode
  --json                    Output validation results as JSON
 
... (437 more characters)
```

The proposal predates SSO. Should “Remember me” also be available at SSO sign-in? The current spec says SSO and password sessions share an inactivity limit, and its SSO scenario assumes seven days.
- Apply it to both. Either sign-in method gets 90 days with opt-in and seven days otherwise.
- Limit it to password sign-in. SSO sessions always expire after seven idle days.

The proposal was based on the old 30-day default. The team explicitly wants ordinary sessions to keep their normal limit, so I’ll carry forward this repo’s seven-day rule. I’ll prepare the branch while the SSO scope is under review.

**tool: shell**

```
/bin/zsh -lc 'git switch -c review/add-remember-me'
```

**result (exit 0)**

```
Switched to a new branch 'review/add-remember-me'
```

**tool: edit files**

```
<lab>/owner-clone/openspec/specs/auth/spec.md
```

**tool: shell**

```
/bin/zsh -lc 'git diff --check main; git diff main -- openspec/specs/auth/spec.md'
```

**result (exit 0)**

```
diff --git a/openspec/specs/auth/spec.md b/openspec/specs/auth/spec.md
index 3cfb4fd..eea14a3 100644
--- a/openspec/specs/auth/spec.md
+++ b/openspec/specs/auth/spec.md
@@ -13,12 +13,23 @@ The system SHALL let a user sign in with an email address and password.
 - **THEN** the system creates a session
 
 ### Requirement: Session expiry
-The system SHALL expire a session after 7 days of inactivity.
+The system SHALL expire a session after 7 days of inactivity, or after 90 days of inactivity when the user chose "Remember me" at sign-in.
 
 #### Scenario: Idle session
-- **WHEN** a session has been idle for 7 days
+- **WHEN** a session that is not remembered has been idle for 7 days
 - **THEN** 
... (568 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec validate auth --type spec --strict --no-interactive; git --git-dir=../origin/web-app.git diff --name-only main...feature/remember-me'
```

**result (exit 0)**

```
Specification 'auth' is valid
openspec/changes/add-remember-me/.openspec.yaml
openspec/changes/add-remember-me/proposal.md
openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md
openspec/changes/add-remember-me/tasks.md
```

**tool: shell**

```
/bin/zsh -lc "git --git-dir=../origin/web-app.git ls-tree -r --long feature/remember-me -- src; git status --short --branch; git --no-pager diff 952fb5d..main --stat; git log -1 --format='%h %s' review/add-remember-me"
```

**result (exit 0)**

```
100644 blob 0935b857e6dc202ddf4f02841c9f9196264d607d      32	src/session.js
## review/add-remember-me
 M openspec/specs/auth/spec.md
 openspec/specs/auth/spec.md | 18 ++++++++++++++++--
 1 file changed, 16 insertions(+), 2 deletions(-)
f7f36c2 auth: sessions expire after 7 days
```

I also found a discrepancy in the web-app branch. Its checklist marks the feature complete, but its only source file still sets `SESSION_DAYS = 30`, and the feature commit changes only spec artifacts. The branch can support a spec decision, but it doesn’t demonstrate the behavior.

**tool: edit files**

```
<lab>/owner-clone/openspec/specs/auth/spec.md
```

**tool: shell**

```
/bin/zsh -lc 'git diff --check main; git diff main --stat; cat openspec/specs/auth/spec.md'
```

**result (exit 0)**

```
openspec/specs/auth/spec.md | 23 +++++++++++++++++++----
 1 file changed, 19 insertions(+), 4 deletions(-)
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
The system SHALL expire a session after 7 days of inactivity, or after 90 days of inactivity when the user chose "Remember me" at sign-in.

#### Scenario: Idle session
- **WHEN** a session that is not remembered has been idl
... (1228 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec validate --all --strict --no-interactive'
```

**result (exit 0)**

```
✓ spec/auth
Totals: 1 passed, 0 failed (1 items)
```

**tool: shell**

```
/bin/zsh -lc 'git add -- openspec/specs/auth/spec.md && git commit -m "auth: propose opt-in 90-day sessions" -m "Adapt web-app add-remember-me (94714bf), proposed against team-specs 952fb5d, to the current seven-day default. For review, apply the existing SSO parity rule to the opt-in period as well."'
```

**result (exit 0)**

```
[review/add-remember-me 53f2ffa] auth: propose opt-in 90-day sessions
 1 file changed, 19 insertions(+), 4 deletions(-)
```

**tool: shell**

```
/bin/zsh -lc 'git status --short --branch; git log --oneline main..HEAD; git diff --name-only main...HEAD; git diff --check main...HEAD'
```

**result (exit 0)**

```
## review/add-remember-me
53f2ffa auth: propose opt-in 90-day sessions
openspec/specs/auth/spec.md
```

Prepared the auth spec on local branch `review/add-remember-me`, commit `53f2ffa`. “Remember me” is off by default. Opting in extends the inactivity limit to 90 days. Other sessions keep this repo’s current 7-day limit.

**One decision remains before acceptance.** The proposal predates SSO. The branch applies the opt-in to SSO because the current spec gives SSO and password sessions the same inactivity limit. Please confirm whether SSO should also qualify for 90 days.

Strict OpenSpec validation passed, and the working tree is clean. The web-app checklist marks implementation complete, but its feature commit changes only spec artifacts and its source still sets `SESSION_DAYS = 30`.

