#!/bin/bash
# E4: paired worktrees with a project-declared store path. Run: bash e4.sh <openspec-repo>
set -u
REPO=${1:?path to openspec repo}; HERE=$(cd "$(dirname "$0")" && pwd)
L=$HERE/e4; rm -rf "$L"; mkdir -p "$L"; cd "$L"
export XDG_DATA_HOME=$L/xdg-data XDG_CONFIG_HOME=$L/xdg-config OPENSPEC_TELEMETRY=0 DO_NOT_TRACK=1 CI=1
export GIT_AUTHOR_NAME=lab GIT_AUTHOR_EMAIL=lab@example.com GIT_COMMITTER_NAME=lab GIT_COMMITTER_EMAIL=lab@example.com
openspec() { node "$REPO/bin/openspec.js" "$@"; }
say() { printf '\n=== %s\n' "$*"; }
short() { sed "s#$L#<lab>#g; s#/private<lab>#<lab>#g"; }

say "1. Store with a global registration (the third checkout)"
openspec store setup team-specs --path "$L/global/team-specs" >/dev/null 2>&1
G=$L/global/team-specs
mkdir -p $G/openspec/specs/auth
printf '# auth Specification\n\n## Purpose\nLogin rules.\n\n## Requirements\n### Requirement: Password login\nThe system SHALL accept a password.\n\n#### Scenario: ok\n- **WHEN** a valid password is sent\n- **THEN** the user is signed in\n' > $G/openspec/specs/auth/spec.md
git -C $G add -A; git -C $G commit -qm "seed auth spec"

say "2. Code repo declares where its checkout of the store lives"
git init -q -b main app; cd app; mkdir -p openspec src/deep
printf 'store:\n  id: team-specs\n  path: .planning\n' > openspec/config.yaml
echo '.planning/' > .gitignore; echo code > src/deep/x.txt
git add -A; git commit -qm init; cat openspec/config.yaml
git worktree add -q ../wt-a -b feat-a; git worktree add -q ../wt-b -b feat-b; cd ..

say "3. New worktree, nothing set up: fails closed with the fix (text, then JSON)"
(cd wt-a && openspec new change add-login 2>&1 | short | tail -3)
(cd wt-a && openspec list --json | short)

say "4. Run the printed fix in each worktree"
for w in wt-a wt-b; do
  FIX=$(cd $w && openspec list --json | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).status[0].fix))')
  echo "$FIX" | short; (eval "$FIX" 2>&1 | short | tail -1)
done

say "5. Same change id in both worktrees, from a nested dir in one"
(cd wt-a/src/deep && openspec new change add-login 2>&1 | short | grep -v Creating)
(cd wt-b && openspec new change add-login 2>&1 | short | grep -v Creating)

say "6. Different delta in each, validate, archive"
for w in a b; do
  C=wt-$w/.planning/openspec/changes/add-login; mkdir -p $C/specs/auth
  printf '## Why\nWorktree %s.\n\n## What Changes\n- auth\n' $w > $C/proposal.md
  printf '## 1. Work\n- [x] 1.1 done in %s\n' $w > $C/tasks.md
  printf '## ADDED Requirements\n### Requirement: Login from %s\nThe system SHALL support login variant %s.\n\n#### Scenario: ok\n- **WHEN** variant %s is used\n- **THEN** it works\n' $w $w $w > $C/specs/auth/spec.md
  (cd wt-$w && openspec validate add-login --strict 2>&1 | short | tail -1 && openspec archive add-login -y 2>&1 | short | tail -2)
done

say "7. Where did it land?"
for d in wt-a/.planning wt-b/.planning global/team-specs; do
  echo "$d: $(grep -c 'Requirement:' $d/openspec/specs/auth/spec.md) reqs [$(grep 'Requirement: Login' $d/openspec/specs/auth/spec.md | tr '\n' ' ')] archive: $(ls $d/openspec/changes/archive 2>/dev/null | tr '\n' ' ')"
done
echo "global checkout git status lines: $(git -C $G status --short | wc -l | tr -d ' ')"
echo "registry: $(grep -c 'team-specs' $XDG_DATA_HOME/openspec/stores/registry.yaml) entry, path $(grep -o 'global/team-specs' $XDG_DATA_HOME/openspec/stores/registry.yaml | head -1)"

say "8. JSON root block and hints (no --store flag)"
(cd wt-a && openspec new change second 2>&1 | short | grep Next; openspec status --change second --json | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);console.log(JSON.stringify({root:j.root,implementationRoot:j.implementationRoot??j.implementation_root},null,1))})' | short)

say "9. Agent wanders: cd into the planning checkout, explicit --store, and a symlink alias"
(cd wt-a/.planning && openspec list --json | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log("unscoped inside .planning ->",JSON.stringify(JSON.parse(d).root)))' | short)
(cd wt-a/.planning/openspec && openspec list --json --store team-specs | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log("--store inside .planning  ->",JSON.stringify(JSON.parse(d).root)))' | short)
(cd wt-b && openspec list --json --store team-specs | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log("--store from wt-b         ->",JSON.stringify(JSON.parse(d).root)))' | short)
ln -s "$L/wt-b" "$L/link with space"
(cd "$L/link with space/src" && openspec list --json | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log("via symlink with space    ->",JSON.stringify(JSON.parse(d).root)))' | short)
(cd /tmp && openspec list --json --store team-specs | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log("--store from /tmp         ->",JSON.stringify(JSON.parse(d).root)))' | short)

say "10. Break things: every case must stop, never fall back to the global checkout"
mv wt-b/.planning wt-b/.planning-moved
(cd wt-b && openspec new change x1 2>&1 | short | tail -1; openspec new change x1 --store team-specs 2>&1 | short | tail -1 | cut -c1-160)
openspec store setup other --path "$L/wt-b/.planning" >/dev/null 2>&1; openspec store unregister other >/dev/null 2>&1
(cd wt-b && openspec new change x2 2>&1 | short | tail -1)
rm -rf wt-b/.planning; mkdir wt-b/.planning
(cd wt-b && openspec new change x3 2>&1 | short | tail -1)
rmdir wt-b/.planning; mv wt-b/.planning-moved wt-b/.planning
printf 'store:\n  id: team-specs\n  path: [oops]\n' > wt-b/openspec/config.yaml
(cd wt-b && openspec new change x4 2>&1 | short | tail -1); git -C wt-b checkout -q openspec/config.yaml
echo "global has x1..x4? $(ls $G/openspec/changes | grep -c '^x' )"

say "11. Copied config into a fresh worktree is harmless (relative path)"
git -C app worktree add -q ../wt-c -b feat-c; cp wt-a/openspec/config.yaml wt-c/openspec/config.yaml
(cd wt-c && openspec new change y 2>&1 | short | tail -1 | cut -c1-200)

say "12. Legacy string pointer and plain repo-local root are unchanged"
git init -q -b main legacy; mkdir legacy/openspec; echo 'store: team-specs' > legacy/openspec/config.yaml
(cd legacy && openspec list --json | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.stringify(JSON.parse(d).root)))' | short)
mkdir -p local/openspec/specs local/openspec/changes
(cd local && openspec list --json | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.stringify(JSON.parse(d).root)))' | short)

say "13. Remove a worktree; the others and the store are untouched"
git -C app worktree remove ../wt-a; echo "remove exit=$?"; git -C $G worktree prune; git -C $G branch --list | tr '\n' ' '; echo
(cd wt-b && openspec list --json | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.stringify(JSON.parse(d).root)))' | short)
