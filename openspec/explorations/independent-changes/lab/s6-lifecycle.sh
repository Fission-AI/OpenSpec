#!/bin/sh
# Lifecycle of a proposed update, across two machines. The developer finishes
# and archives the work, deletes the branch, and comes back later. The owner
# takes part of it with a plain edit to the spec, declines the rest, and both
# sides can see what happened without a queue or a status file.
. "$(dirname "$0")/lib.sh"
make_store; make_app; make_owner
git init -q --bare "$LAB/origin/web-app.git" 2>/dev/null || true

say "1. One change proposes two things to the shared auth spec. The work is implemented, merged, archived, and the branch deleted."
worktree wt-remember feature/remember-me
write_change "$LAB/wt-remember" remember-me <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity, or after 90 days when the user chose "Remember me".

#### Scenario: Idle session
- **WHEN** a session has been idle for 30 days
- **THEN** the system requires the user to sign in again

## ADDED Requirements

### Requirement: Remember me at sign-in
The system SHALL offer a "Remember me" choice at sign-in, on by default.

#### Scenario: Choice shown
- **WHEN** a user opens the sign-in form
- **THEN** the form shows a "Remember me" choice
D
cd "$LAB/wt-remember"
sed -i.bak 's/- \[ \]/- [x]/' openspec/changes/remember-me/tasks.md; rm openspec/changes/remember-me/tasks.md.bak
run openspec archive remember-me --yes
git add -A; git commit -qm "Remember me"; PROPOSED="$(git rev-parse --short HEAD)"
cd "$LAB/web-app"; git merge -q --no-ff feature/remember-me -m "Merge remember-me"; git push -q origin main
git worktree remove --force "$LAB/wt-remember"; git branch -qD feature/remember-me
run git branch --list

say "2. Weeks later, anyone in web-app runs the command they already run. Nothing had to be remembered."
run openspec list

say "3. The owner, in their own clone, with web-app only as a remote. They read the file, see what changed since it was written, and edit the spec directly. They take the Session expiry change and decline 'on by default'."
cd "$LAB/owner/team-specs"; git checkout -q main; git pull -q
git fetch -q "$LAB/origin/web-app.git" main
F="$(git ls-tree -r --name-only FETCH_HEAD | grep 'remember-me/spec-updates/team-specs/auth/spec.md')"
echo "\$ git show FETCH_HEAD:$F | head -1"; git show "FETCH_HEAD:$F" | head -1
BASE="$(git show "FETCH_HEAD:$F" | head -1 | sed 's/.*revision \([0-9a-f]*\).*/\1/')"
run git cat-file -e "$BASE^{commit}"; echo "(exit 0: that revision is in this repository, so the file is for this repository)"
run git diff --stat "$BASE" HEAD -- openspec/specs/auth/spec.md; echo "(no output: the spec has not changed since the update was written)"
git checkout -qb remember-me
python3 - <<'PY'
import re
p='openspec/specs/auth/spec.md'; s=open(p).read()
s=s.replace('The system SHALL expire a session after 30 days of inactivity.','The system SHALL expire a session after 30 days of inactivity, or after 90 days when the user chose "Remember me".')
open(p,'w').write(s)
PY
git commit -qam "Sessions last 90 days with Remember me

Taken from web-app change remember-me (web-app@$(git rev-parse --short FETCH_HEAD), $F).
Not taken: \"Remember me at sign-in\" on by default. Security wants it off by default."
git checkout -q main; git merge -q --no-ff remember-me -m "Merge remember-me"; git push -q origin main
run git log -1 --format=%B remember-me

say "4. The developer pulls team-specs. The same command shows what was taken and what was not."
(cd "$LAB/team-specs" && git pull -q)
cd "$LAB/web-app"; run openspec list

say "5. The developer accepts the decision: changes the code, and takes the declined requirement out of the proposal. Git keeps what it said."
A="$(ls -d openspec/changes/archive/*remember-me)"
python3 - "$A/spec-updates/team-specs/auth/spec.md" <<'PY'
import sys
p=sys.argv[1]; s=open(p).read(); open(p,'w').write(s[:s.index('## ADDED Requirements')].rstrip()+'\n')
PY
git commit -qam "Remember me stays off by default, as team-specs decided"
run openspec list

say "6. Why does the auth spec say 90 days? Asked in the spec repo with Git, after the web-app branch is gone."
cd "$LAB/owner/team-specs"
run git log --format='%h %s' -S'90 days' -- openspec/specs/auth/spec.md
echo "\$ git fetch web-app main && git show FETCH_HEAD:<archived change>/proposal.md"
git fetch -q "$LAB/origin/web-app.git" main; git show "FETCH_HEAD:$(dirname "$(dirname "$(dirname "$(dirname "$F")")")")/proposal.md"
