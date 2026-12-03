# d4-history-claude

**tool: Bash**

```
ls -R openspec 2>/dev/null | head -80; git log --stat --format='--- %h %an %ad %s%n%b' | head -120
```

**result**

```
changes
config.yaml
specs

openspec/changes:
archive

openspec/changes/archive:
2026-12-03-add-remember-me

openspec/changes/archive/2026-12-03-add-remember-me:
design.md
proposal.md
specs
tasks.md

openspec/changes/archive/2026-12-03-add-remember-me/specs:
auth

openspec/changes/archive/2026-12-03-add-remember-me/specs/auth:
spec.md

openspec/specs:
auth

openspec/specs/auth:
spec.md
--- baa29dc owner Thu Dec 3 01:46:09 2026 -0800 Merge add-remember-me

--- cbabab3 owner Thu Dec 3 01:46:08 2026 -0800 Accept add-remember-me from web-app


 .../2026-12-03-add-remember-me}/.openspec.yaml     |  0
 .../2026-12-03-add-remember-me}/design.md          |  0
 .../2026-12-03-add-remember-me}/proposal
... (1837 more characters)
```

**tool: Bash**

```
cat openspec/specs/auth/spec.md; echo =====; for f in openspec/changes/archive/2026-12-03-add-remember-me/{.openspec.yaml,proposal.md,design.md,tasks.md,specs/auth/spec.md}; do echo "=== $f"; cat $f; done; echo =====; git show f8b152c 1586ebf -- openspec/specs/auth/spec.md; git show cbabab3 -- openspec/changes/archive/2026-12-03-add-remember-me/tasks.md; cat .openspec-store/store.yaml openspec/config.yaml; git remote -v; git branch -a
```

**result**

```
Brace expansion
```

**tool: Bash**

```
cat openspec/specs/auth/spec.md; echo =====; d=openspec/changes/archive/2026-12-03-add-remember-me; for f in .openspec.yaml proposal.md design.md tasks.md specs/auth/spec.md; do echo "=== $f"; cat "$d/$f"; done; echo =====; git show f8b152c 1586ebf -- openspec/specs/auth/spec.md; git show cbabab3 -- "$d/tasks.md"; cat .openspec-store/store.yaml openspec/config.yaml; git remote -v; git branch -a
```

**result**

```
A variable in this command can't be checked before it runs
```

**tool: Bash**

```
cat openspec/specs/auth/spec.md; echo =====; cd openspec/changes/archive/2026-12-03-add-remember-me && for f in .openspec.yaml proposal.md design.md tasks.md specs/auth/spec.md; do echo "=== $f"; cat "$f"; done
```

**result**

```
A variable in this command can't be checked before it runs
```

**tool: Bash**

```
git show f8b152c 1586ebf 5b5d46a -- openspec/specs/auth/spec.md; git show cbabab3 -- openspec/changes/archive/2026-12-03-add-remember-me/tasks.md; cat .openspec-store/store.yaml openspec/config.yaml; git remote -v; git branch -a
```

**result**

```
commit f8b152c1c668a1d34734b81363c787556e56f793
Author: owner <owner@example.test>
Date:   Thu Dec 3 01:37:19 2026 -0800

    Sessions expire after 7 days of inactivity

diff --git a/openspec/specs/auth/spec.md b/openspec/specs/auth/spec.md
index 95af009..fab02a9 100644
--- a/openspec/specs/auth/spec.md
+++ b/openspec/specs/auth/spec.md
@@ -13,8 +13,8 @@ The system SHALL let a user sign in with an email address and password.
 - **THEN** the system creates a session
 
 ### Requirement: Session expiry
-The system SHALL expire a session after 30 days of inactivity.
+The system SHALL expire a session after 7 days of inactivity.
 
 #### Scenario: Idle session
-- **WHEN** a session has been idle f
... (4287 more characters)
```

Now the current spec and the archived change files.

**tool: Read**

```
<lab>/owner-clone/openspec/specs/auth/spec.md
```

**result**

```
1	# auth Specification
2	
3	## Purpose
4	Shared authentication behavior for every application.
5	
6	## Requirements
7	
8	### Requirement: Password login
9	The system SHALL let a user sign in with an email address and password. At sign-in, the system SHALL offer a "Remember me" option that is not selected unless the user selects it, and SHALL record on the created session whether it was selected.
10	
11	#### Scenario: Valid credentials
12	- **WHEN** a user submits a valid email and password
13	- **THEN** the system creates a session
14	
15	#### Scenario: Sign in with Remember me selected
16	- **WHEN** a user submits a valid email and password with "Remember me" selected
17	- **THEN** the syst
... (1980 more characters)
```

**tool: Read**

```
<lab>/owner-clone/openspec/changes/archive/2026-12-03-add-remember-me/proposal.md
```

**result**

```
1	# Proposal
2	
3	<!-- Submitted by the web-app team (web-app branch remember-me, change add-remember-me), written against team-specs@1586ebf. The spec delta is taken unchanged from that branch. -->
4	
5	## Why
6	
7	The shared `auth` spec signs users out after 7 days of inactivity, so people who use an app now and then on a personal device have to sign in more often than they want. A "Remember me" choice at password sign-in lets those users keep a longer-lived session. Everyone else keeps the current limit.
8	
9	## What Changes
10	
11	- Password sign-in offers a "Remember me" option. It is off unless the user selects it, and the choice is recorded on the session.
12	- A remembered session ex
... (1323 more characters)
```

**tool: Read**

```
<lab>/owner-clone/openspec/changes/archive/2026-12-03-add-remember-me/design.md
```

**result**

```
1	# Design
2	
3	## Context
4	
5	The shared `auth` spec defines a single 7-day inactivity limit and says SSO sessions must not outlive it. Each application implements the spec in its own repository. The web-app team proposed this delta and implemented it in web-app. Their implementation design is in web-app's `openspec/changes/add-remember-me/design.md`. This document covers only the decisions that belong to the shared spec.
6	
7	## Goals / Non-Goals
8	
9	**Goals:**
10	- Define "Remember me" once, so every application behaves the same way.
11	- Keep the SSO guarantee as strong as it is today.
12	
13	**Non-Goals:**
14	- How each application stores the choice or checks expiry.
15	- Changing the
... (1567 more characters)
```

**tool: Read**

```
<lab>/owner-clone/openspec/changes/archive/2026-12-03-add-remember-me/.openspec.yaml
```

**result**

```
1	schema: spec-driven
2	created: 2026-12-03
3
```

**tool: Bash**

```
cat .openspec-store/store.yaml; git log --oneline main..add-remember-me; git log --oneline add-remember-me -3; git diff 629598b cbabab3 --stat
```

**result**

```
version: 1
id: team-specs
cbabab3 Accept add-remember-me from web-app
629598b Propose add-remember-me from web-app
1586ebf Add SSO login
 .../2026-12-03-add-remember-me}/.openspec.yaml     |  0
 .../2026-12-03-add-remember-me}/design.md          |  0
 .../2026-12-03-add-remember-me}/proposal.md        |  0
 .../2026-12-03-add-remember-me}/specs/auth/spec.md |  0
 .../2026-12-03-add-remember-me}/tasks.md           |  8 +++---
 openspec/specs/auth/spec.md                        | 32 +++++++++++++++++++---
 6 files changed, 32 insertions(+), 8 deletions(-)
```

The auth spec got its current session rules from three edits. Only the last one, `add-remember-me`, went through an OpenSpec change. The other two were committed straight to the spec, so the repo doesn't record why they were made.

## Where each rule came from

| What the spec says | Commit | Where it came from |
|---|---|---|
| Sessions expire after **30 days** idle (the original rule) | `5b5d46a` "Add auth spec" by `lab` | When the shared `team-specs` store was first set up. |
| Changed to **7 days** idle | `f8b152c` "Sessions expire after 7 days of inactivity" by `owner` | A direct edit to `openspec/specs/auth/spec.md`. There's no proposal and the commit message has no body, so the reason for going from 30 to 7 isn't written down anywhere. |
| **SSO login**: an SSO session must not outlive the idle limit | `1586ebf` "Add SSO login" by `owner` | Also a direct edit with no change record. Its reason is written into the requirement itself: access should end soon after the identity provider removes the user. |
| **Remember me**: remembered sessions last **90 days**, everything else keeps 7, SSO sessions are never remembered | `629598b`, `cbabab3`, merged in `baa29dc` | The `add-remember-me` change, proposed by the **web-app team**. This is the only one with a full record, archived at `openspec/changes/archive/2026-12-03-add-remember-me/`. |

## Why Remember me was added

The reasoning comes from the archived `proposal.md` and `design.md`:
- **The problem:** with a 7-day limit, people who use an app now and then on a personal device have to sign in more often than they want.
- **Remember me is off by default** and only offered on password sign-in, so nothing changes for anyone who doesn't choose it.
- **SSO sessions are never remembered.** This keeps the existing SSO rule intact: access still ends within 7 idle days after the identity provider removes someone. That's why `spec.md:43` now refers to "the 7-day inactivity limit for sessions that are not remembered".
- **Sessions that existed before the change count as not remembered** (`spec.md:38-40`). That way no application has to migrate data and no existing session gets a longer life.
- **Accepted risk:** a stolen remembered session can be used for up to 90 idle days. The proposal says excluding SSO keeps that longer window away from accounts an organization's identity provider controls, and the design says applications should label the option as meant for personal devices.

## How it got into the spec

1. `629598b` (by <redacted>) brought in web-app's proposal. The commit says the spec changes are copied unchanged from web-app's `remember-me` branch, written against `team-specs@1586ebf`. The proposal, design and tasks were rewritten to cover only the shared spec; web-app's implementation design stays in web-app's repo.
2. `cbabab3` (by `owner`) accepted it. That commit archived the change, applied its changes to the spec, and marked all four tasks done. Those tasks include spec owners approving the 90-day limit and the "SHALL offer" wording, plus telling web-app and the other application owners.

## What I couldn't confirm

- **The 30 → 7 day change has no recorded reason.** If you need that history, it's in a conversation or ticket outside this repo.
- **Whether the copy matches web-app's original.** The web-app repo isn't here, so I couldn't check that the spec changes really match web-app's branch.
- **Whether the follow-up tasks happened.** The tasks are ticked, but nothing in this repo shows the approval or the messages to the app teams.
- **Applications may now be out of spec.** "SHALL offer" makes Remember me required, so any application that hasn't added it no longer meets the spec.

---

turns: 11, duration: 35s

