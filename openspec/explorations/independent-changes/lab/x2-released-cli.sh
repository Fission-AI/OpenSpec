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
# A change with a delta for this repo's own spec and a proposed update for team-specs.
mkdir -p openspec/specs/session-ui && printf '# session-ui Specification\n\n## Purpose\nHow the web app shows session state to a signed-in user.\n\n## Requirements\n\n### Requirement: Expiry warning\nThe system SHALL warn a user one day before their session expires.\n\n#### Scenario: Warning shown\n- **WHEN** a session has one day left\n- **THEN** the app shows a warning\n' > openspec/specs/session-ui/spec.md
cp -R openspec/changes/shorter-sessions openspec/changes/mixed
mkdir -p openspec/changes/mixed/specs/session-ui && printf '## MODIFIED Requirements\n\n### Requirement: Expiry warning\nThe system SHALL warn a user two days before their session expires.\n\n#### Scenario: Warning shown\n- **WHEN** a session has two days left\n- **THEN** the app shows a warning\n' > openspec/changes/mixed/specs/session-ui/spec.md
sed -i.bak 's/- \[ \]/- [x]/' openspec/changes/*/tasks.md; rm openspec/changes/*/tasks.md.bak
git add -A; git commit -qm "Three changes"
run old --version
say "A change with only a proposed update for another root, one that modifies a requirement"
run old validate shorter-sessions
run old status --change shorter-sessions
run old archive shorter-sessions --yes
say "A change with only a proposed update for another root, one that adds a requirement"
run old archive add-sso --yes
say "A change with a local delta and a proposed update"
run old validate mixed
run old archive mixed --yes
say "What the released CLI wrote"
run git status --short openspec/specs
run find openspec/specs -type f
run find openspec/changes/archive -path '*spec-updates*' -type f
run git -C "$LAB/team-specs" status --short
