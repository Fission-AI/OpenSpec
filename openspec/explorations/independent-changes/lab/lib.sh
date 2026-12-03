# Shared fixture for the independent-changes lab. Source it; do not run it.
# Everything lives under $LAB and an isolated XDG home, so the machine's real
# store registry is never touched.
set -eu
: "${OPENSPEC_BIN:?set OPENSPEC_BIN to the openspec entry point (bin/openspec.js)}"
LAB="${LAB:-$(mktemp -d)}"
mkdir -p "$LAB"
LAB="$(cd "$LAB" && pwd -P)"
export XDG_CONFIG_HOME="$LAB/xdg/config" XDG_DATA_HOME="$LAB/xdg/data"
export OPENSPEC_TELEMETRY=0 DO_NOT_TRACK=1 NO_COLOR=1
export GIT_AUTHOR_NAME=lab GIT_AUTHOR_EMAIL=lab@example.test
export GIT_COMMITTER_NAME=lab GIT_COMMITTER_EMAIL=lab@example.test

openspec() { node "$OPENSPEC_BIN" "$@"; }
say() { printf '\n=== %s\n' "$*"; }
run() { printf '$ %s\n' "$*" | sed "s#$LAB#<lab>#g"; "$@" 2>&1 | sed "s#$LAB#<lab>#g" || true; }

# One shared spec repo (a store) with an auth spec, pushed to a bare origin.
make_store() {
  git init -q --bare "$LAB/origin/team-specs.git"
  (cd "$LAB" && openspec store setup team-specs --path "$LAB/team-specs" >/dev/null)
  mkdir -p "$LAB/team-specs/openspec/specs/auth"
  cat > "$LAB/team-specs/openspec/specs/auth/spec.md" <<'SPEC'
# auth Specification

## Purpose
Shared authentication behavior for every application.

## Requirements

### Requirement: Password login
The system SHALL let a user sign in with an email address and password.

#### Scenario: Valid credentials
- **WHEN** a user submits a valid email and password
- **THEN** the system creates a session

### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 30 days
- **THEN** the system requires the user to sign in again
SPEC
  (cd "$LAB/team-specs" && git add -A && git commit -qm "Add auth spec" \
    && git branch -M main && git remote add origin "$LAB/origin/team-specs.git" && git push -qu origin main)
}

# A code repo that keeps its changes beside its code and reads team-specs.
make_app() {
  mkdir -p "$LAB/web-app/src" && cd "$LAB/web-app" && git init -q && git branch -M main
  echo "export const SESSION_DAYS = 30;" > src/session.js
  openspec init --tools none . >/dev/null 2>&1
  printf 'schema: spec-driven\nreferences:\n  - team-specs\n' > openspec/config.yaml
  git add -A && git commit -qm "Init web-app"
}

# write_change <worktree> <change> <delta body on stdin>, aimed at team-specs/auth
write_change() {
  wt="$1"; name="$2"
  (cd "$wt" && openspec new change "$name" >/dev/null 2>&1)
  c="$wt/openspec/changes/$name"
  mkdir -p "$c/specs/@team-specs/auth"
  cat > "$c/specs/@team-specs/auth/spec.md"
  printf '## Why\nPlanned in the lab to exercise proposed updates to a shared spec owned elsewhere.\n\n## What Changes\n- See the auth delta.\n' > "$c/proposal.md"
  printf '## 1. Work\n- [ ] 1.1 Implement\n' > "$c/tasks.md"
}
