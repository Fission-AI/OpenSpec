#!/bin/sh
# Scenario 4: abandoned and partially accepted changes.
. "$(dirname "$0")/../lib.sh"
make_store; make_app
git clone -q "$LAB/origin/team-specs.git" "$LAB/owner-clone"

say "Partial: a change proposes two updates; the owner has taken one so far"
write_change "$LAB/web-app" sso-and-expiry <<'D'
## ADDED Requirements

### Requirement: Enterprise SSO login
The system SHALL let a user sign in through their organization's SAML identity provider.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
D
cd "$LAB/owner-clone"; openspec sync "$LAB/web-app/openspec/changes/sso-and-expiry" >/dev/null
git commit -qam "auth: SSO"; git push -q origin main; git -C "$LAB/team-specs" pull -q
cat >> "$LAB/web-app/openspec/changes/sso-and-expiry/specs/@team-specs/auth/spec.md" <<'D'

## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
cd "$LAB/web-app"; run openspec status --change sso-and-expiry

say "Finishing the tasks does not make the shared spec say it: archive waits"
sed -i.bak 's/\[ \]/[x]/' openspec/changes/sso-and-expiry/tasks.md && rm openspec/changes/sso-and-expiry/tasks.md.bak
run openspec archive sso-and-expiry --yes

say "The owner takes the rest; only the pending part is written"
cd "$LAB/owner-clone"; run openspec sync "$LAB/web-app/openspec/changes/sso-and-expiry"
git commit -qam "auth: 7 days"; git push -q origin main; git -C "$LAB/team-specs" pull -q
cd "$LAB/web-app"; run openspec archive sso-and-expiry --yes

say "Abandoned: a change that was never taken leaves the shared spec alone"
write_change "$LAB/web-app" passwordless <<'D'
## REMOVED Requirements

### Requirement: Password login
**Reason**: Replaced by magic links.
**Migration**: None.
D
cd "$LAB/web-app"; run openspec status --change passwordless
rm -rf openspec/changes/passwordless
echo "(change folder deleted)"; run git -C "$LAB/team-specs" status --short
run grep -c "Requirement: Password login" "$LAB/team-specs/openspec/specs/auth/spec.md"

say "Abandoned after the work shipped: archive keeps the history, drops the proposal"
write_change "$LAB/web-app" passwordless <<'D'
## REMOVED Requirements

### Requirement: Password login
**Reason**: Replaced by magic links.
**Migration**: None.
D
sed -i.bak 's/\[ \]/[x]/' openspec/changes/passwordless/tasks.md && rm openspec/changes/passwordless/tasks.md.bak
run openspec archive passwordless --yes --skip-specs
run grep -c "Requirement: Password login" "$LAB/team-specs/openspec/specs/auth/spec.md"
