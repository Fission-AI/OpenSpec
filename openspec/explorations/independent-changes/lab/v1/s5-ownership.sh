#!/bin/sh
# Scenario 5: the code repo has its own `auth` spec AND the shared store has
# one. A change touches both. Which spec each delta is aimed at is in its path.
. "$(dirname "$0")/../lib.sh"
make_store; make_app
mkdir -p "$LAB/web-app/openspec/specs/auth"
cat > "$LAB/web-app/openspec/specs/auth/spec.md" <<'SPEC'
# auth Specification

## Purpose
How web-app presents sign-in. The shared rules live in team-specs.

## Requirements

### Requirement: Sign-in page
The web app SHALL show a sign-in page with email and password fields.

#### Scenario: Open sign-in
- **WHEN** a signed-out user opens the app
- **THEN** the sign-in page is shown
SPEC
git -C "$LAB/web-app" add -A; git -C "$LAB/web-app" commit -qm "Local auth spec"

write_change "$LAB/web-app" add-sso <<'D'
## ADDED Requirements

### Requirement: Enterprise SSO login
The system SHALL let a user sign in through their organization's SAML identity provider.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
D
mkdir -p "$LAB/web-app/openspec/changes/add-sso/specs/auth"
cat > "$LAB/web-app/openspec/changes/add-sso/specs/auth/spec.md" <<'D'
## ADDED Requirements

### Requirement: SSO button
The web app SHALL show a "Sign in with SSO" button on the sign-in page.

#### Scenario: Button visible
- **WHEN** a signed-out user opens the app
- **THEN** the SSO button is shown
D
cd "$LAB/web-app"; run find openspec/changes/add-sso/specs -name spec.md
run openspec status --change add-sso; run openspec validate add-sso

say "The owner takes only what is aimed at team-specs"
git clone -q "$LAB/origin/team-specs.git" "$LAB/owner-clone"; cd "$LAB/owner-clone"
run openspec sync "$LAB/web-app/openspec/changes/add-sso"; run git status --short
git commit -qam "auth: SSO"; git push -q origin main; git -C "$LAB/team-specs" pull -q

say "Archive in the code repo applies only the local delta"
cd "$LAB/web-app"; sed -i.bak 's/\[ \]/[x]/' openspec/changes/add-sso/tasks.md && rm openspec/changes/add-sso/tasks.md.bak
run openspec archive add-sso --yes; run git status --short

say "A delta may only name a root the repo declares"
write_change "$LAB/web-app" billing-tweak <<'D'
## ADDED Requirements

### Requirement: Placeholder
The system SHALL do a thing.

#### Scenario: Thing
- **WHEN** x
- **THEN** y
D
mv openspec/changes/billing-tweak/specs/@team-specs openspec/changes/billing-tweak/specs/@billing-specs
run openspec validate billing-tweak

say "A new shared capability is created in the store, not in the code repo"
write_change "$LAB/web-app" add-audit <<'D'
## Purpose
What every application records about sign-in activity, for security review.

## ADDED Requirements

### Requirement: Sign-in audit trail
The system SHALL record every sign-in attempt with its outcome.

#### Scenario: Failed attempt
- **WHEN** a sign-in attempt fails
- **THEN** the attempt is recorded with its reason
D
mv openspec/changes/add-audit/specs/@team-specs/auth openspec/changes/add-audit/specs/@team-specs/audit
run openspec status --change add-audit
cd "$LAB/owner-clone"; git pull -q; run openspec sync "$LAB/web-app/openspec/changes/add-audit"; run git status --short
