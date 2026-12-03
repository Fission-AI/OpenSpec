#!/bin/sh
# Scenario 1: two worktrees plan against the same shared spec, touching
# different requirements. SSO is accepted while session expiry is in flight.
. "$(dirname "$0")/../lib.sh"
make_store; make_app
git -C "$LAB/web-app" worktree add -q "$LAB/wt-sso" -b add-sso
git -C "$LAB/web-app" worktree add -q "$LAB/wt-expiry" -b shorter-sessions

say "A plans SSO in its code worktree"
write_change "$LAB/wt-sso" add-sso <<'D'
## ADDED Requirements

### Requirement: Enterprise SSO login
The system SHALL let a user sign in through their organization's SAML identity provider.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
D
cd "$LAB/wt-sso"; run openspec status --change add-sso; run openspec validate add-sso

say "B plans shorter sessions in its own worktree"
write_change "$LAB/wt-expiry" shorter-sessions <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
cd "$LAB/wt-expiry"; run openspec status --change shorter-sessions
run cat openspec/changes/shorter-sessions/.openspec-base.yaml

say "The shared checkout is untouched by planning"
run git -C "$LAB/team-specs" status --short

say "A's update is accepted: a spec owner pulls it into a branch of team-specs"
git clone -q "$LAB/origin/team-specs.git" "$LAB/owner-clone"; cd "$LAB/owner-clone"; git checkout -qb spec/add-sso
run openspec sync "$LAB/wt-sso/openspec/changes/add-sso"
run git diff --stat
git commit -qam "auth: add enterprise SSO (from web-app add-sso)"; git checkout -q main; git merge -q --ff-only spec/add-sso; git push -q origin main

say "B's developer pulls the shared specs; a fresh session resumes B"
git -C "$LAB/team-specs" pull -q
cd "$LAB/wt-expiry"; run openspec status --change shorter-sessions

say "B is accepted later, from a new branch of team-specs"
cd "$LAB/owner-clone"; git checkout -qb spec/shorter-sessions
run openspec sync "$LAB/wt-expiry/openspec/changes/shorter-sessions"
run git diff
git commit -qam "auth: 7 day sessions"; git checkout -q main; git merge -q --ff-only spec/shorter-sessions; git push -q origin main
git -C "$LAB/team-specs" pull -q

say "Both accepted: SSO survived, expiry is 7 days"
run grep -n "Requirement:\|days" "$LAB/team-specs/openspec/specs/auth/spec.md"
cd "$LAB/wt-sso"; run openspec status --change add-sso
cd "$LAB/wt-expiry"; run openspec status --change shorter-sessions
