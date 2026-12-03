#!/bin/sh
# Environments. What the developer's side can and cannot say when the shared
# spec repo is read-only, shallow, or not on the machine at all. The owner's
# side (a separate clone that reaches web-app only through its remote) is in
# s1-three-changes.sh.
. "$(dirname "$0")/lib.sh"
make_store; make_app
write_change "$LAB/web-app" add-sso <<'D'
## ADDED Requirements

### Requirement: Enterprise SSO login
The system SHALL let a user sign in through their organization's SAML identity provider.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
D
cd "$LAB/web-app"

say "1. Read-only checkout of team-specs. Planning, status, validate and archive never write there, so nothing fails."
chmod -R a-w "$LAB/team-specs"
report add-sso
run openspec validate add-sso
chmod -R u+w "$LAB/team-specs"

say "2. A shallow or stale checkout that lacks the revision the delta names."
BASE="$(git -C "$LAB/team-specs" rev-parse HEAD)"
(cd "$LAB/team-specs" && echo note > NOTES.md && git add -A && git commit -qm "Unrelated commit" && git push -q origin main)
rm -rf "$LAB/team-specs.full"; mv "$LAB/team-specs" "$LAB/team-specs.full"
git clone -q --depth 1 "file://$LAB/origin/team-specs.git" "$LAB/team-specs"
cp -R "$LAB/team-specs.full/.openspec-store" "$LAB/team-specs/" 2>/dev/null || true
report add-sso

say "3. Another machine: team-specs is not checked out at all."
rm -rf "$LAB/team-specs"
report add-sso
run openspec validate add-sso
echo "exit code: $(openspec validate add-sso >/dev/null 2>&1; echo $?)"

say "4. The work can still be finished and archived there."
sed -i.bak 's/- \[ \]/- [x]/' openspec/changes/add-sso/tasks.md; rm openspec/changes/add-sso/tasks.md.bak
run openspec archive add-sso --yes
