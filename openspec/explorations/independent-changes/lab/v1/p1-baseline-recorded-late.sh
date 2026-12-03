#!/bin/sh
# First prototype (commit 3a93d032) only. The planning base is written by the
# first `status`, which can be after the spec moved. The base then holds the
# newer text and an accepted update is overwritten without a warning.
. "$(dirname "$0")/../lib.sh"
make_store; make_app
say "The agent reads the shared spec: sessions expire after 30 days"
grep -n "days of inactivity" "$LAB/team-specs/openspec/specs/auth/spec.md"

say "Before the agent's first status, another change (7 days) is merged and pulled"
git clone -q "$LAB/origin/team-specs.git" "$LAB/owner-clone"; cd "$LAB/owner-clone"
sed -i.bak 's/30 days/7 days/g' openspec/specs/auth/spec.md && rm openspec/specs/auth/spec.md.bak
git commit -qam "auth: 7 day sessions"; git push -q origin main; git -C "$LAB/team-specs" pull -q

say "The agent writes its delta from the 30-day text it read, then runs status"
write_change "$LAB/web-app" remember-me <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity, or after 90 days when the user chose "remember me".

#### Scenario: Idle session
- **WHEN** a session has been idle for 30 days
- **THEN** the system requires the user to sign in again
D
cd "$LAB/web-app"; run openspec status --change remember-me
run grep -n "days of inactivity" openspec/changes/remember-me/.openspec-base.yaml

say "The owner takes it: no refusal, and the accepted 7 days is gone"
cd "$LAB/owner-clone"; run openspec sync "$LAB/web-app/openspec/changes/remember-me"
run grep -n "days of inactivity" openspec/specs/auth/spec.md
