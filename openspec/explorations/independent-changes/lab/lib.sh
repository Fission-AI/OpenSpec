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
# Fixed dates, so commit ids in the captured outputs are the same on every run.
export GIT_AUTHOR_DATE="2026-12-01T12:00:00Z" GIT_COMMITTER_DATE="2026-12-01T12:00:00Z"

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
  mkdir -p "$c/spec-updates/team-specs/auth"
  # First line: which spec the file is for and the revision it was written against,
  # as `openspec instructions` tells an agent to write it. NO_BASE=1 leaves it out.
  { [ -n "${NO_BASE:-}" ] || echo "<!-- Proposed update to openspec/specs/auth/spec.md in team-specs, written against revision $(git -C "$LAB/team-specs" rev-parse HEAD) -->"
    cat; } > "$c/spec-updates/team-specs/auth/spec.md"
  printf '## Why\nPlanned in the lab to exercise proposed updates to a shared spec owned elsewhere.\n\n## What Changes\n- See the auth delta.\n' > "$c/proposal.md"
  printf '## 1. Work\n- [ ] 1.1 Implement\n' > "$c/tasks.md"
}

# The spec owner's side: their own clone of team-specs, and web-app reachable
# only as a remote. Nothing is shared with the developer's machine but the two
# Git remotes.
make_owner() {
  git init -q --bare "$LAB/origin/web-app.git"
  (cd "$LAB/web-app" && git remote add origin "$LAB/origin/web-app.git" && git push -qu origin main)
  git clone -q "$LAB/origin/team-specs.git" "$LAB/owner/team-specs"
}

# worktree <name> <branch>: a web-app worktree for one piece of work
worktree() { git -C "$LAB/web-app" worktree add -q "$LAB/$1" -b "$2"; }

# publish <worktree>: commit the change and push its branch, as a pull request would
publish() { (cd "$LAB/$1" && git add -A && git commit -qm "${2:-Propose change}" && git push -qu origin HEAD 2>/dev/null); }

# adopt <branch> <change>: what the owner (or their agent) does with ordinary
# Git and files. Fetch the branch, copy the change folder into this root, and
# move its spec-updates/team-specs/<capability> files into the change's specs/ folder.
adopt() {
  cd "$LAB/owner/team-specs"; git checkout -q main; git pull -q; git checkout -qb "adopt/$2"
  git fetch -q "$LAB/origin/web-app.git" "$1"
  git archive FETCH_HEAD "openspec/changes/$2" | tar -x
  c="openspec/changes/$2"
  mkdir -p "$c/specs"; mv "$c/spec-updates/team-specs/"* "$c/specs/"; rm -r "$c/spec-updates"
  printf '\nSource: web-app, branch %s, commit %s\n' "$1" "$(git rev-parse --short FETCH_HEAD)" >> "$c/proposal.md"
  sed -i.bak 's/- \[ \]/- [x]/' "$c/tasks.md"; rm "$c/tasks.md.bak"
}

# accept <change>: the owner merges it the way any change in their root is merged
accept() {
  cd "$LAB/owner/team-specs"
  openspec archive "$1" --yes >/dev/null 2>&1
  git add -A; git commit -qm "Accept $1 from web-app"; git checkout -q main; git merge -q --no-ff "adopt/$1" -m "Merge adopt/$1"; git push -q origin main
  (cd "$LAB/team-specs" && git pull -q)   # the developer pulls team-specs
}

# report <change>: `openspec status`, showing only the part about proposed updates
report() {
  printf '$ openspec status --change %s\n' "$1"
  openspec status --change "$1" 2>&1 | sed "s#$LAB#<lab>#g" | sed -n '/^Proposed/,$p' | grep . || echo "(no proposed updates reported)"
}
