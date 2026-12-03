#!/bin/sh
# What a released CLI does with a change that carries a delta for another
# root. Build the fixture with this branch, then run status, validate and
# archive with OLD_BIN (the entry point of a released openspec).
: "${OLD_BIN:?set OLD_BIN to a released openspec entry point}"
. "$(dirname "$0")/lib.sh"
old() { node "$OLD_BIN" "$@"; }
make_store; make_app
write_change "$LAB/web-app" shorter-sessions <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
write_change "$LAB/web-app" add-sso <<'D'
## ADDED Requirements

### Requirement: Enterprise SSO login
The system SHALL let a user sign in through their organization's SAML identity provider.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
D
cd "$LAB/web-app"
sed -i.bak 's/- \[ \]/- [x]/' openspec/changes/*/tasks.md; rm openspec/changes/*/tasks.md.bak
run old --version
say "A delta that modifies a requirement"
run old validate shorter-sessions
run old archive shorter-sessions --yes
say "A delta that only adds a requirement"
run old validate add-sso
run old archive add-sso --yes
run find openspec/specs -type f
run git -C "$LAB/team-specs" status --short
