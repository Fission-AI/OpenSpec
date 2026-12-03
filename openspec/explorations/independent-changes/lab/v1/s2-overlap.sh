#!/bin/sh
# Scenario 2: two changes modify the SAME requirement of the shared spec.
. "$(dirname "$0")/../lib.sh"
make_store; make_app
git -C "$LAB/web-app" worktree add -q "$LAB/wt-a" -b shorter-sessions
git -C "$LAB/web-app" worktree add -q "$LAB/wt-b" -b remember-me

write_change "$LAB/wt-a" shorter-sessions <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
write_change "$LAB/wt-b" remember-me <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity, or after 90 days when the user chose "remember me".

#### Scenario: Idle session
- **WHEN** a session has been idle for 30 days
- **THEN** the system requires the user to sign in again

#### Scenario: Remembered session
- **WHEN** a remembered session has been idle for 90 days
- **THEN** the system requires the user to sign in again
D
(cd "$LAB/wt-a" && openspec status --change shorter-sessions >/dev/null 2>&1)
(cd "$LAB/wt-b" && openspec status --change remember-me >/dev/null 2>&1)

say "A (7 days) is accepted first"
git clone -q "$LAB/origin/team-specs.git" "$LAB/owner-clone"; cd "$LAB/owner-clone"
openspec sync "$LAB/wt-a/openspec/changes/shorter-sessions" >/dev/null
git commit -qam "auth: 7 day sessions"; git push -q origin main; git -C "$LAB/team-specs" pull -q

say "B resumes: status names the requirement that moved"
cd "$LAB/wt-b"; run openspec status --change remember-me; run openspec validate remember-me

say "An owner who tries to take B as written is refused, and nothing is written"
cd "$LAB/owner-clone"; run openspec sync "$LAB/wt-b/openspec/changes/remember-me"; run git status --short

say "B reconciles: keeps A's 7 days, adds its 90 day case, then rebases"
cat > "$LAB/wt-b/openspec/changes/remember-me/specs/@team-specs/auth/spec.md" <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity, or after 90 days when the user chose "remember me".

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again

#### Scenario: Remembered session
- **WHEN** a remembered session has been idle for 90 days
- **THEN** the system requires the user to sign in again
D
cd "$LAB/wt-b"; run openspec rebase remember-me

say "Now the owner can take it"
cd "$LAB/owner-clone"; run openspec sync "$LAB/wt-b/openspec/changes/remember-me"; run git diff -U0
