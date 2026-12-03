#!/bin/sh
# Scenario 8: a change is accepted, then a later change rewrites the same
# requirement. The first change must still read as accepted and archive.
. "$(dirname "$0")/../lib.sh"
make_store; make_app
git -C "$LAB/web-app" worktree add -q "$LAB/wt-a" -b shorter-sessions

write_change "$LAB/wt-a" shorter-sessions <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
(cd "$LAB/wt-a" && openspec status --change shorter-sessions >/dev/null 2>&1)

say "A (7 days) is accepted"
git clone -q "$LAB/origin/team-specs.git" "$LAB/owner-clone"; cd "$LAB/owner-clone"
openspec sync "$LAB/wt-a/openspec/changes/shorter-sessions" >/dev/null
git commit -qam "auth: 7 day sessions"; git push -q origin main; git -C "$LAB/team-specs" pull -q
cd "$LAB/wt-a"; run openspec status --change shorter-sessions

say "Later the owners move the same requirement to 14 days"
cd "$LAB/owner-clone"
sed -i.bak 's/7 days/14 days/g' openspec/specs/auth/spec.md && rm openspec/specs/auth/spec.md.bak
git commit -qam "auth: 14 day sessions"; git push -q origin main; git -C "$LAB/team-specs" pull -q

say "A still reads as accepted (the owning repo's history has its text) and archives"
cd "$LAB/wt-a"; run openspec status --change shorter-sessions
printf '## 1. Work\n- [x] 1.1 Implement\n' > openspec/changes/shorter-sessions/tasks.md
run openspec archive shorter-sessions --yes
run git -C "$LAB/team-specs" status --short
