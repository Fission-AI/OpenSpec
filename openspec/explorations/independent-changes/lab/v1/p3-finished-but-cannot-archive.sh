#!/bin/sh
# First prototype (commit 3a93d032) only. The code is merged and the shared
# spec update is waiting for another team. Archive refuses.
. "$(dirname "$0")/../lib.sh"
make_store; make_app
write_change "$LAB/web-app" shorter-sessions <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
cd "$LAB/web-app"
printf '## 1. Work\n- [x] 1.1 Implement\n' > openspec/changes/shorter-sessions/tasks.md
run openspec archive shorter-sessions --yes
