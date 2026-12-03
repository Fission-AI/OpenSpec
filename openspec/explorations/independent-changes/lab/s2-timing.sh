#!/bin/sh
# Timing. The spec moves between reading it and writing the delta, an update
# is prepared but not merged, and the work is finished before the spec owner
# has looked.
. "$(dirname "$0")/lib.sh"
make_store; make_app; make_owner
owner_changes_expiry() { # the owners merge a 14-day limit while the developer is planning
  (cd "$LAB/team-specs" && sed -i.bak 's/30 days/14 days/g' openspec/specs/auth/spec.md && rm openspec/specs/auth/spec.md.bak && git commit -qam "Sessions expire after 14 days" && git push -q origin main)
}

say "1. The agent reads the spec and the revision together, the spec then moves, and the delta is written with the revision that was read."
cd "$LAB/web-app"
READ="$(git -C "$LAB/team-specs" rev-parse HEAD)"
owner_changes_expiry
NO_BASE=1 write_change "$LAB/web-app" shorter-sessions <<'D'
<!-- Proposed update to openspec/specs/auth/spec.md in team-specs, written against revision READ -->

## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
sed -i.bak "s/revision READ/revision $READ/" openspec/changes/shorter-sessions/spec-updates/team-specs/auth/spec.md; rm openspec/changes/shorter-sessions/spec-updates/team-specs/auth/spec.md.bak
report shorter-sessions

say "2. The limit of this: the agent reads the spec, the spec moves, and only then does the agent ask for the revision. The line names the newer revision, so the report cannot tell."
f=openspec/changes/shorter-sessions/spec-updates/team-specs/auth/spec.md
sed -i.bak "1s/revision [0-9a-f]\{40\}/revision $(git -C "$LAB/team-specs" rev-parse HEAD)/" "$f"; rm "$f.bak"
report shorter-sessions
echo "(The delta was written from the 30-day text but claims the 14-day revision. A reviewer still sees 14 becoming 7 in the owner's diff. The instructions print the revision beside the spec listing so both are read in one step.)"

say "3. No first line at all: the report still says what the spec says now, and validate asks for the line."
NO_BASE=1 write_change "$LAB/web-app" add-sso <<'D'
## ADDED Requirements

### Requirement: Enterprise SSO login
The system SHALL let a user sign in through their organization's SAML identity provider.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
D
report add-sso
run openspec validate add-sso

say "4. Prepared but not merged. The owner applies the update on a branch of the checkout this machine reads. The report says which branch it read, and claims nothing more."
cd "$LAB/team-specs"; git checkout -qb accept/shorter-sessions
sed -i.bak 's/14 days/7 days/g' openspec/specs/auth/spec.md; rm openspec/specs/auth/spec.md.bak
cd "$LAB/web-app"; report shorter-sessions
(cd "$LAB/team-specs" && git commit -qam "Sessions expire after 7 days")
report shorter-sessions
say "   Back on main, where it is not merged."
(cd "$LAB/team-specs" && git checkout -q main)
report shorter-sessions

say "5. The code is done and merged. The spec owner has not looked yet. Archive goes through and says what is still open."
sed -i.bak 's/- \[ \]/- [x]/' openspec/changes/shorter-sessions/tasks.md; rm openspec/changes/shorter-sessions/tasks.md.bak
run openspec archive shorter-sessions --yes
run git -C "$LAB/team-specs" status --short
run find openspec/changes/archive -name spec.md
