#!/bin/sh
# Scenario 3: a developer who can read the shared specs but cannot write them,
# and a machine that does not have the shared specs at all.
. "$(dirname "$0")/../lib.sh"
make_store; make_app
chmod -R a-w "$LAB/team-specs"
trap 'chmod -R u+w "$LAB/team-specs"' EXIT

say "Plan against a read-only checkout of the shared specs"
write_change "$LAB/web-app" shorter-sessions <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
cd "$LAB/web-app"; run openspec status --change shorter-sessions; run openspec validate shorter-sessions
run ls openspec/changes/shorter-sessions

say "The developer cannot take it into the shared checkout, and OpenSpec does not try"
cd "$LAB/team-specs"; run openspec sync "$LAB/web-app/openspec/changes/shorter-sessions"
run git status --short

say "What the developer hands over is the change itself: it rides the code PR"
cd "$LAB/web-app"; git add -A; git commit -qm "Plan shorter sessions"; run git show --stat --format=%s HEAD

say "A spec owner takes it from their own clone, reading the code repo's branch"
git clone -q "$LAB/origin/team-specs.git" "$LAB/owner-clone"; cd "$LAB/owner-clone"
run openspec sync "$LAB/web-app/openspec/changes/shorter-sessions"; run git status --short

say "A machine without the shared specs (CI, a new teammate)"
cd "$LAB/web-app"; XDG_DATA_HOME="$LAB/xdg/empty"; export XDG_DATA_HOME
run openspec status --change shorter-sessions; run openspec validate shorter-sessions; echo "validate exit: $?"
