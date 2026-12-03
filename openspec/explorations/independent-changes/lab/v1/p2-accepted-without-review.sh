#!/bin/sh
# First prototype (commit 3a93d032) only. "accepted" is read off whatever the
# local checkout says, so an uncommitted, unreviewed edit reads as accepted,
# and so does text that was merged and then reverted.
. "$(dirname "$0")/../lib.sh"
make_store; make_app
write_change "$LAB/web-app" shorter-sessions <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
cd "$LAB/web-app"; openspec status --change shorter-sessions >/dev/null 2>&1

say "Someone runs sync in the registered checkout. Nothing is committed or reviewed"
cd "$LAB/team-specs"; openspec sync "$LAB/web-app/openspec/changes/shorter-sessions" >/dev/null
run git status --short
cd "$LAB/web-app"; run openspec status --change shorter-sessions

say "The owners commit it, then reject it and revert"
cd "$LAB/team-specs"; git commit -qam "auth: 7 day sessions"; git revert --no-edit HEAD >/dev/null
run git log --oneline -3
cd "$LAB/web-app"; run openspec status --change shorter-sessions

say "The owners then settle on 14 days instead. History still has the 7-day text"
cd "$LAB/team-specs"
sed -i.bak 's/30 days/14 days/g' openspec/specs/auth/spec.md && rm openspec/specs/auth/spec.md.bak
git commit -qam "auth: 14 day sessions"
cd "$LAB/web-app"; run openspec status --change shorter-sessions
