#!/bin/sh
# The existing repo-local workflow: specs and code in one repo, one pull
# request, no references. Run it with OPENSPEC_BIN set to a build of main and
# to a build of this branch: the output is the same.
. "$(dirname "$0")/lib.sh"
mkdir -p "$LAB/app/src" && cd "$LAB/app" && git init -q && git branch -M main
echo "export const SESSION_DAYS = 30;" > src/session.js
openspec init --tools none . >/dev/null 2>&1
mkdir -p openspec/specs/auth
cat > openspec/specs/auth/spec.md <<'SPEC'
# auth Specification

## Purpose
Authentication behavior for this application.

## Requirements

### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 30 days
- **THEN** the system requires the user to sign in again
SPEC
git add -A; git commit -qm init; git checkout -qb shorter-sessions
openspec new change shorter-sessions >/dev/null 2>&1
c=openspec/changes/shorter-sessions; mkdir -p $c/specs/auth
cat > $c/specs/auth/spec.md <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
printf '## Why\nRepo-local run in the lab: specs and code reviewed together in one PR.\n\n## What Changes\n- auth\n' > $c/proposal.md
printf '## 1. Work\n- [x] 1.1 Change SESSION_DAYS\n' > $c/tasks.md
echo "export const SESSION_DAYS = 7;" > src/session.js
run openspec status --change shorter-sessions; run openspec validate shorter-sessions
run openspec instructions apply --change shorter-sessions
run openspec archive shorter-sessions --yes
git add -A; git commit -qm "Shorter sessions"
say "One PR carries code, spec and the archived change"
run git diff --stat main..HEAD
run find openspec -type f
