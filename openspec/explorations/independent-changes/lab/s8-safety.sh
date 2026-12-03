#!/bin/sh
# The one place the report blocks. Everywhere else it informs. When the owner
# takes a proposal up as a change and archives it, that command rewrites a
# spec, so it refuses to replace a requirement its author never saw.
. "$(dirname "$0")/lib.sh"
make_store; make_app; make_owner
worktree wt-remember feature/remember-me
write_change "$LAB/wt-remember" remember-me <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity, or after 90 days when the user chose "Remember me".

#### Scenario: Idle session
- **WHEN** a session has been idle for 30 days
- **THEN** the system requires the user to sign in again
D
publish wt-remember

say "1. After the proposal was written, the owners cut the limit to 7 days."
(cd "$LAB/owner/team-specs" && sed -i.bak 's/30 days/7 days/g' openspec/specs/auth/spec.md && rm openspec/specs/auth/spec.md.bak && git commit -qam "Sessions expire after 7 days" && git push -q origin main)

say "2. An owner (or their agent) takes the proposal up as a change and archives it without looking."
adopt feature/remember-me remember-me
run openspec archive remember-me --yes
rc=0; openspec archive remember-me --yes >/dev/null 2>&1 || rc=$?; echo "exit code: $rc"
run grep -n "SHALL expire" openspec/specs/auth/spec.md
run ls openspec/changes

say "3. The same change on main today (no revision line): the 7-day decision is replaced without a word."
sed -i.bak 1d openspec/changes/remember-me/specs/auth/spec.md; rm openspec/changes/remember-me/specs/auth/spec.md.bak
cp -R "$LAB/owner/team-specs" "$LAB/owner/team-specs-noline"
(cd "$LAB/owner/team-specs-noline" && run openspec archive remember-me --yes | tail -3 && run grep -n "SHALL expire" openspec/specs/auth/spec.md)
git checkout -q -- . 2>/dev/null; git fetch -q "$LAB/origin/web-app.git" feature/remember-me; git show FETCH_HEAD:openspec/changes/remember-me/spec-updates/team-specs/auth/spec.md > openspec/changes/remember-me/specs/auth/spec.md

say "4. The owner reviews it against the current spec, keeps 7 days, sets the first line to the revision they reviewed against, and archives."
f=openspec/changes/remember-me/specs/auth/spec.md
sed -i.bak -e "1s/revision [0-9a-f]\{40\}/revision $(git rev-parse main)/" -e 's/30 days/7 days/g' "$f"; rm "$f.bak"
run openspec archive remember-me --yes | tail -4
run grep -n "SHALL expire" openspec/specs/auth/spec.md

say "5. Two owners edit the same requirement directly at the same time. Git stops the second merge, as it does for any file."
cd "$LAB/owner/team-specs"; git add -A; git commit -qm "Accept remember-me"; git checkout -q main; git merge -q "adopt/remember-me"
git checkout -qb a; sed -i.bak 's/7 days of inactivity/5 days of inactivity/' openspec/specs/auth/spec.md; rm openspec/specs/auth/spec.md.bak; git commit -qam "5 days"
git checkout -q main; git checkout -qb b; sed -i.bak 's/7 days of inactivity/9 days of inactivity/' openspec/specs/auth/spec.md; rm openspec/specs/auth/spec.md.bak; git commit -qam "9 days"
git checkout -q main; git merge -q a; run git merge b
