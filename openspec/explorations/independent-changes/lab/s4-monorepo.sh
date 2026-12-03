#!/bin/sh
# One repository, two `openspec/` folders. apps/web keeps its changes beside
# its code and proposes an update to a spec that packages/platform owns. No
# store, no registry, no store metadata: the reference is a path.
. "$(dirname "$0")/lib.sh"
mkdir -p "$LAB/shop/packages/platform" "$LAB/shop/apps/web/src" && cd "$LAB/shop" && git init -q && git branch -M main
(cd packages/platform && openspec init --tools none . >/dev/null 2>&1 && mkdir -p openspec/specs/auth && cat > openspec/specs/auth/spec.md <<'SPEC'
# auth Specification

## Purpose
Authentication behavior every app in this repository shares.

## Requirements

### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 30 days
- **THEN** the system requires the user to sign in again
SPEC
)
(cd apps/web && openspec init --tools none . >/dev/null 2>&1 && printf 'schema: spec-driven\nreferences:\n  - id: platform\n    path: ../../packages/platform\n' > openspec/config.yaml)
git add -A; git commit -qm init
say "1. apps/web declares the reference by path."
run cat apps/web/openspec/config.yaml
cd apps/web
openspec new change shorter-sessions >/dev/null 2>&1
say "2. Instructions tell the agent where the delta goes and how to start it."
echo '$ openspec instructions specs --change shorter-sessions   (the referenced roots block)'
openspec instructions specs --change shorter-sessions 2>/dev/null | sed -n '/^<referenced_stores>/,/^<\/referenced_stores>/p' | sed "s#$LAB#<lab>#g" | cut -c1-700
c=openspec/changes/shorter-sessions; mkdir -p $c/spec-updates/platform/auth
cat > $c/spec-updates/platform/auth/spec.md <<D
<!-- Proposed update to openspec/specs/auth/spec.md in platform, written against revision $(git rev-parse HEAD) -->

## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
printf '## Why\nShorter sessions for the web app, which needs the shared auth spec to say so.\n\n## What Changes\n- auth\n' > $c/proposal.md
printf '## 1. Work\n- [x] 1.1 Change SESSION_DAYS\n' > $c/tasks.md
report shorter-sessions; run openspec validate shorter-sessions

say "3. The platform owners take it up in packages/platform. Same repository, so it can be the same pull request."
cd "$LAB/shop/packages/platform"
mkdir -p openspec/changes && cp -R ../../apps/web/openspec/changes/shorter-sessions openspec/changes/
c=openspec/changes/shorter-sessions; mkdir -p $c/specs; mv $c/spec-updates/platform/auth $c/specs/auth; rm -r $c/spec-updates
printf '\nSource: apps/web/openspec/changes/shorter-sessions\n' >> $c/proposal.md
report shorter-sessions
run openspec archive shorter-sessions --yes

say "4. Back in apps/web."
cd "$LAB/shop/apps/web"; report shorter-sessions
run openspec archive shorter-sessions --yes
run git -C "$LAB/shop" status --short
