#!/bin/sh
# Baseline on unmodified main: what today's OpenSpec does with the same team.
# Run with OPENSPEC_BIN pointing at a build of main.
. "$(dirname "$0")/lib.sh"
make_store; make_app
git -C "$LAB/web-app" worktree add -q "$LAB/wt-a" -b shorter-sessions
git -C "$LAB/web-app" worktree add -q "$LAB/wt-b" -b remember-me

say "B1a. Change beside the code, delta names the shared spec: ADDED forks a local copy"
cd "$LAB/wt-a"; openspec new change add-sso >/dev/null 2>&1
c=openspec/changes/add-sso; mkdir -p $c/specs/auth
cat > $c/specs/auth/spec.md <<'D'
## ADDED Requirements

### Requirement: Enterprise SSO login
The system SHALL let a user sign in through their organization's SAML identity provider.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
D
printf '## Why\nBaseline run for the lab, exercising a delta that names a shared spec.\n\n## What Changes\n- auth\n' > $c/proposal.md
printf '## 1. Work\n- [x] 1.1 Done\n' > $c/tasks.md
run openspec validate add-sso
run openspec archive add-sso --yes
run find openspec/specs -name spec.md
run git -C "$LAB/team-specs" status --short
git checkout -q . ; git clean -fdq

say "B1b. Same, with MODIFIED: nowhere to apply it"
openspec new change shorter-sessions >/dev/null 2>&1
c=openspec/changes/shorter-sessions; mkdir -p $c/specs/auth
cat > $c/specs/auth/spec.md <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
printf '## Why\nBaseline run for the lab, exercising a delta that names a shared spec.\n\n## What Changes\n- auth\n' > $c/proposal.md
printf '## 1. Work\n- [x] 1.1 Done\n' > $c/tasks.md
run openspec archive shorter-sessions --yes
git clean -fdq

say "B2. Today's documented answer: both changes live in the one shared store checkout"
store_change() {
  name="$1"; (cd "$2" && openspec new change "$name" --store team-specs >/dev/null 2>&1)
  c="$LAB/team-specs/openspec/changes/$name"; mkdir -p "$c/specs/auth"; cat > "$c/specs/auth/spec.md"
  printf '## Why\nBaseline run for the lab, two changes sharing one store checkout.\n\n## What Changes\n- auth\n' > "$c/proposal.md"
  printf '## 1. Work\n- [x] 1.1 Done\n' > "$c/tasks.md"
}
store_change shorter-sessions "$LAB/wt-a" <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
store_change remember-me "$LAB/wt-b" <<'D'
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
echo "Planning two changes wrote into the shared checkout:"
run git -C "$LAB/team-specs" status --short
echo "Neither code worktree carries its plan:"
run git -C "$LAB/wt-a" status --short
cd "$LAB/wt-a"; run openspec archive shorter-sessions --yes --store team-specs
cd "$LAB/wt-b"; run openspec validate remember-me --store team-specs
run openspec archive remember-me --yes --store team-specs
echo "Accepted 7 day expiry after the second archive:"
run grep -n "days" "$LAB/team-specs/openspec/specs/auth/spec.md"
