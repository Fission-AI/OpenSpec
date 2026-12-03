#!/bin/sh
# Fixture for the representation comparison (experiment R1).
# usage: r1-representation-fixture.sh <delta|copy|prose|nobase>
# nobase is the delta with no revision recorded: the control for whether the base matters.
#
# web-app proposes "remember me" (90 days) against the shared auth spec while
# sessions expire after 30 days. Before the spec owner looks at it, two other
# updates are merged: SSO, and a 7-day expiry. The owner has their own clone of
# team-specs and NO checkout of web-app: the proposal reaches them as a branch
# on web-app's remote.
REPR="${1:?delta, copy or prose}"
. "$(dirname "$0")/../lib.sh"
make_store; make_app
BASE="$(git -C "$LAB/team-specs" rev-parse HEAD)"
git init -q --bare "$LAB/origin/web-app.git"
cd "$LAB/web-app"; git remote add origin "$LAB/origin/web-app.git"; git push -qu origin main
git checkout -qb feature/remember-me
openspec new change add-remember-me >/dev/null 2>&1
C=openspec/changes/add-remember-me
cat > $C/proposal.md <<'P'
## Why
People on personal devices are signed out too often. Let them opt in to a longer session.

## What Changes
- Sign-in offers "Remember me". A remembered session expires after 90 days of inactivity.
- Other sessions keep the normal inactivity limit.
P
printf '## 1. Work\n- [x] 1.1 Add the remember flag at sign-in\n- [x] 1.2 Apply the 90-day limit to remembered sessions\n' > $C/tasks.md

EXPIRY='### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity, or after 90 days of inactivity when the user chose "Remember me" at sign-in.

#### Scenario: Idle session
- **WHEN** a session that is not remembered has been idle for 30 days
- **THEN** the system requires the user to sign in again

#### Scenario: Idle remembered session
- **WHEN** a remembered session has been idle for 90 days
- **THEN** the system requires the user to sign in again'
REMEMBER='### Requirement: Remember me at sign-in
The system SHALL offer a "Remember me" choice at sign-in, off by default.

#### Scenario: Opt in
- **WHEN** a user selects "Remember me" and signs in
- **THEN** the new session is marked as remembered'

case "$REPR" in
delta)
  mkdir -p "$C/specs/@team-specs/auth"
  { echo "<!-- Proposed update to openspec/specs/auth/spec.md in team-specs, written against team-specs@$BASE -->"
    printf '\n## ADDED Requirements\n\n%s\n\n## MODIFIED Requirements\n\n%s\n' "$REMEMBER" "$EXPIRY"; } > "$C/specs/@team-specs/auth/spec.md" ;;
nobase)
  mkdir -p "$C/specs/@team-specs/auth"
  printf '## ADDED Requirements\n\n%s\n\n## MODIFIED Requirements\n\n%s\n' "$REMEMBER" "$EXPIRY" > "$C/specs/@team-specs/auth/spec.md" ;;
copy)
  mkdir -p "$C/specs/@team-specs/auth"
  { echo "<!-- Proposed revision of openspec/specs/auth/spec.md in team-specs: an edited copy of team-specs@$BASE -->"
    sed '/^### Requirement: Session expiry/,$d' "$LAB/team-specs/openspec/specs/auth/spec.md"
    printf '%s\n\n%s\n' "$EXPIRY" "$REMEMBER"; } > "$C/specs/@team-specs/auth/spec.md" ;;
prose)
  cat >> $C/proposal.md <<P

## Shared spec impact
The auth spec in team-specs (read at team-specs@$BASE) needs two updates:
- Session expiry: a remembered session expires after 90 days of inactivity instead of the normal limit.
- New requirement: sign-in offers a "Remember me" choice, off by default, that marks the new session as remembered.
P
  ;;
*) echo "unknown representation $REPR" >&2; exit 2 ;;
esac
git add -A; git commit -qm "Add remember me"; git push -qu origin feature/remember-me

# Meanwhile the spec owners merge SSO and a 7-day expiry.
git clone -q "$LAB/origin/team-specs.git" "$LAB/owner-clone"; cd "$LAB/owner-clone"
cat >> openspec/specs/auth/spec.md <<'S'

### Requirement: SSO login
The system SHALL let a user sign in through their organization's identity provider.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
S
git commit -qam "auth: add SSO login"
sed -i.bak 's/30 days/7 days/g' openspec/specs/auth/spec.md && rm openspec/specs/auth/spec.md.bak
cat >> openspec/specs/auth/spec.md <<'S'

### Requirement: SSO session expiry
The system SHALL expire an SSO session after the same inactivity period as a password session.

#### Scenario: Idle SSO session
- **WHEN** an SSO session has been idle for 7 days
- **THEN** the system requires the user to sign in again
S
git commit -qam "auth: sessions expire after 7 days"; git push -q origin main
mkdir -p "$LAB/transcripts" "$LAB/bin"
cat > "$LAB/bin/openspec" <<W
#!/bin/sh
export XDG_CONFIG_HOME="$LAB/xdg/config" XDG_DATA_HOME="$LAB/xdg/data" OPENSPEC_TELEMETRY=0 DO_NOT_TRACK=1 NO_COLOR=1
exec node "$OPENSPEC_BIN" "\$@"
W
chmod +x "$LAB/bin/openspec"
echo "ready: $LAB (base $BASE)"
