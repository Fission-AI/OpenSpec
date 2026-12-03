#!/bin/sh
# Scenario 6: centralized planning. Changes are planned in the spec repo itself,
# before any implementation repo is chosen. Same deltas, same states, no @.
. "$(dirname "$0")/../lib.sh"
make_store
central_change() {
  name="$1"; (cd "$LAB/team-specs" && openspec new change "$name" >/dev/null 2>&1)
  c="$LAB/team-specs/openspec/changes/$name"; mkdir -p "$c/specs/auth"; cat > "$c/specs/auth/spec.md"
  printf '## Why\nPlanned centrally in the lab, before an implementation repo is chosen.\n\n## What Changes\n- auth\n' > "$c/proposal.md"
  printf '## 1. Work\n- [ ] 1.1 Implement in whichever repos take this on\n' > "$c/tasks.md"
}
central_change shorter-sessions <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
central_change remember-me <<'D'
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
cd "$LAB/team-specs"; run openspec status --change shorter-sessions; openspec status --change remember-me >/dev/null 2>&1

say "The first is taken into the specs (sync by name: the change lives in this root)"
run openspec sync shorter-sessions; git add -A; git commit -qm "auth: 7 days"

say "The second planned against the old text; the same guard applies inside one root"
run openspec status --change remember-me; run openspec sync remember-me
