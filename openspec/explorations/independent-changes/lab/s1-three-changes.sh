#!/bin/sh
# Three changes to one shared spec, from three worktrees of the code repo.
# Covers: independent changes, non-overlapping updates, overlapping updates,
# a conflict of meaning across requirements, and where the history ends up.
. "$(dirname "$0")/lib.sh"
make_store; make_app; make_owner

worktree wt-sso feature/sso
write_change "$LAB/wt-sso" add-sso <<'D'
## ADDED Requirements

### Requirement: Enterprise SSO login
The system SHALL let a user sign in through their organization's SAML identity provider. An SSO session expires after 30 days of inactivity, like any other session.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
D
worktree wt-expiry feature/shorter-sessions
write_change "$LAB/wt-expiry" shorter-sessions <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
worktree wt-remember feature/remember-me
write_change "$LAB/wt-remember" remember-me <<'D'
## ADDED Requirements

### Requirement: Remember me at sign-in
The system SHALL offer a "Remember me" choice at sign-in, off by default.

#### Scenario: Opt in
- **WHEN** a user selects "Remember me" and signs in
- **THEN** the new session is marked as remembered

## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity, or after 90 days when the user chose "Remember me".

#### Scenario: Idle session
- **WHEN** a session that is not remembered has been idle for 30 days
- **THEN** the system requires the user to sign in again
D
publish wt-sso; publish wt-expiry; publish wt-remember

say "1. Three changes planned side by side. The shared spec repo has not been written to."
cd "$LAB/wt-sso"; report add-sso
run git -C "$LAB/team-specs" status --short

say "2. The spec owner takes up SSO from its branch, in their own clone. No OpenSpec command is involved in the handover."
adopt feature/sso add-sso
run git status --short
report add-sso
accept add-sso
run git log --oneline -3

say "3. Non-overlapping: shorter-sessions touches a different requirement. Nothing to reconcile, but the report says what else moved."
cd "$LAB/wt-expiry"; report shorter-sessions
echo "(The SSO text says SSO sessions expire after 30 days. Only a reader can see that this now disagrees with 7 days. The 'also changed' line is the prompt to look.)"
adopt feature/shorter-sessions shorter-sessions
report shorter-sessions
accept shorter-sessions

say "4. Overlapping: remember-me modifies the requirement that just changed."
cd "$LAB/wt-remember"; report remember-me
run openspec validate remember-me
say "   The owner sees the same thing if they adopt it as it is."
adopt feature/remember-me remember-me
report remember-me
git checkout -q main; git branch -qD adopt/remember-me; git clean -qfd

say "5. The author updates the delta to keep 7 days, and sets its first line to the revision they read."
cd "$LAB/wt-remember"
NOW="$(git -C "$LAB/team-specs" rev-parse HEAD)"
f=openspec/changes/remember-me/spec-updates/team-specs/auth/spec.md
sed -i.bak -e "1s/revision [0-9a-f]\{40\}/revision $NOW/" -e 's/after 30 days of inactivity, or/after 7 days of inactivity, or/' -e 's/idle for 30 days/idle for 7 days/' "$f"; rm "$f.bak"
report remember-me
publish wt-remember "Keep the 7-day limit"
adopt feature/remember-me remember-me
report remember-me
accept remember-me

say "6. All three are in the shared spec."
run grep -E "^### Requirement|SHALL" "$LAB/team-specs/openspec/specs/auth/spec.md"
cd "$LAB/wt-remember"; report remember-me

say "7. History. Why does Session expiry say 7 days? Asked in the spec repo, with Git and the files already there."
cd "$LAB/owner/team-specs"
run git log --oneline -S"7 days of inactivity." -- openspec/specs/auth/spec.md
run ls openspec/changes/archive
run tail -2 openspec/changes/archive/*-shorter-sessions/proposal.md
