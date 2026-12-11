#!/bin/bash
# Real-Git scenarios for dedicated store checkouts (prototype for #2390).
# Throwaway lab script: builds nothing, asserts nothing, prints what each
# scenario returns so a reader can compare it with the issue.
#
# Usage: pnpm build && scripts/lab/dedicated-store-checkout-scenarios.sh
# Needs git and jq. Works in a temp folder with HOME and XDG redirected, so it
# never touches the real store registry.
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
LAB="$(mktemp -d "${TMPDIR:-/tmp}/openspec-dedicated-lab.XXXXXX")"
LAB="$(cd "$LAB" && pwd -P)"
echo "lab: $LAB"
mkdir -p "$LAB/home" "$LAB/xdg-data" "$LAB/xdg-config"
export HOME="$LAB/home" XDG_DATA_HOME="$LAB/xdg-data" XDG_CONFIG_HOME="$LAB/xdg-config"
export GIT_AUTHOR_NAME=lab GIT_AUTHOR_EMAIL=lab@example.com GIT_COMMITTER_NAME=lab GIT_COMMITTER_EMAIL=lab@example.com
export OPENSPEC_TELEMETRY=0 DO_NOT_TRACK=1
os() { node "$REPO/bin/openspec.js" "$@"; }
code() { jq -c '{root: (.root // null | if . then {path, source, store_id, binding} else null end), status: [.status[]? | {code, message: (.message[0:110])}]}' 2>/dev/null; }
h() { echo; echo "== $* =="; }
cd "$LAB"

h "setup: registered store + code repo declaring dedicated"
os store setup team-specs --path "$LAB/stores/team-specs" --json | jq -c '{store: .store.id, status}'
mkdir app && cd app && git init -q -b main && echo hi > README.md && git add . && git commit -qm init
git branch old-branch
mkdir openspec && printf 'store:\n  id: team-specs\n  checkout: dedicated\n' > openspec/config.yaml
git add . && git commit -qm "use dedicated store checkouts"

h "S1 unbound: list --json"
os list --json | jq '.status[0] | {code, message, fix, store}'
h "S1b unbound: status --change x / instructions create / new change"
os status --change x --json | code; os instructions create --json | code; os new change demo --json 2>&1 | code

h "S2 bind the registered checkout -> refused"
os store bind "$LAB/stores/team-specs" --json | jq -c '.status[0] | {code, message}'

h "S3 main checkout: create store worktree, bind, list"
git -C "$LAB/stores/team-specs" worktree add -q "$LAB/stores/team-specs-app" -b plan/app
os store bind "$LAB/stores/team-specs-app" --json | jq -c '{store, path, changed}'
os list --json | code
os store bind "$LAB/stores/team-specs-app" --json | jq -c '{rebind_same_changed: .changed}'
echo "code repo git status: [$(git status --porcelain)]"

h "S4 code worktree A: binding does not travel; bind own; changes isolated"
git worktree add -q "$LAB/app-wt-a" -b feat/a
cd "$LAB/app-wt-a"; os list --json | code
git -C "$LAB/stores/team-specs" worktree add -q "$LAB/stores/team-specs-a" -b plan/a
os store bind "$LAB/stores/team-specs-a" --json | jq -c '{path, changed}'
os new change change-in-a >/dev/null 2>&1; echo "A sees: $(os list --json | jq -c '[.changes[].name]')"
cd "$LAB/app"; os new change change-in-main >/dev/null 2>&1; echo "main sees: $(os list --json | jq -c '[.changes[].name]')"
echo "registered checkout changes dir: $(ls "$LAB/stores/team-specs/openspec/changes" 2>/dev/null | tr '\n' ' ')"
echo "store checkout A git status: $(git -C "$LAB/stores/team-specs-a" status --porcelain | tr '\n' ' ')"

h "S5 worktree B binds A's checkout on purpose -> allowed, then unbound"
git worktree add -q "$LAB/app-wt-b" -b feat/b; cd "$LAB/app-wt-b"
os store bind "$LAB/stores/team-specs-a" --json | jq -c '{path, changed}'; os store unbind --json | jq -c '{removed}'

h "S6 separate clone of code repo"
git clone -q "$LAB/app" "$LAB/app-clone"; cd "$LAB/app-clone"; os list --json | code
git clone -q "$LAB/stores/team-specs" "$LAB/stores/team-specs-clone"
os store bind "$LAB/stores/team-specs-clone" --json | jq -c '{path, changed}'; os list --json | code

h "S7 branch switch in worktree A keeps the binding"
cd "$LAB/app-wt-a"; git checkout -q -b feat/a2; os list --json | jq -c '{root: .root.path, changes: [.changes[].name]}'

h "S8 stale binding: checkout moved"
mv "$LAB/stores/team-specs-clone" "$LAB/stores/moved"; cd "$LAB/app-clone"
os list --json | jq '.status[0] | {code, message, fix}'
os store bind "$LAB/stores/moved" --json | jq -c '.status[0] | {code}'
mv "$LAB/stores/moved" "$LAB/stores/team-specs-clone"; os list --json | code

h "S9 copied project directory"
cp -R "$LAB/app-clone" "$LAB/app-copy"; cd "$LAB/app-copy"; os list --json | jq -c '.status[0] | {code, message}'

h "S10 nested worktree on a branch without openspec/"
cd "$LAB/app"; git worktree add -q .worktrees/old old-branch; cd .worktrees/old
ls -a | tr '\n' ' '; echo
os list --json | jq '.status[0] | {code, message}'

h "S11 --store flag"
cd "$LAB/app-wt-a"; echo "from bound project: $(os list --json --store team-specs | jq -c '.root | {path, source}')"
cd "$LAB/stores/team-specs-a"; echo "from inside bound checkout: $(os list --json --store team-specs | jq -c '.root | {path, source}')"
cd "$LAB/stores/team-specs-a"; echo "inside bound checkout, no flag: $(os list --json | jq -c '.root | {path, source}')"
cd "$LAB/app-wt-b"; echo "from unbound project: $(os list --json --store team-specs | jq -c '.status[0].code')"
cd "$LAB"; echo "from elsewhere: $(os list --json --store team-specs | jq -c '.root | {path, source}')"

git -C "$LAB/stores/team-specs" worktree add -q "$LAB/stores/team-specs-race" -b plan/race
git -C "$LAB/app" worktree add -q "$LAB/app-wt-c" -b feat/c

h "S13 bind from a subfolder writes to the project root"
mkdir -p "$LAB/app-wt-b/packages/api"; cd "$LAB/app-wt-b/packages/api"
os store bind "$LAB/stores/team-specs-race" --json | jq -c '{project, binding}'; ls "$LAB/app-wt-b/packages/api"

h "S14 store not registered on this machine"
export XDG_DATA_HOME="$LAB/xdg-empty"; mkdir -p "$XDG_DATA_HOME"
cd "$LAB/app-wt-c"; os list --json | jq '.status[0] | {code, fix, store}'
git -C "$LAB/stores/team-specs" worktree add -q "$LAB/stores/team-specs-c" -b plan/c
os store bind "$LAB/stores/team-specs-c" --json | jq -c '{path, changed}'; os list --json | code
export XDG_DATA_HOME="$LAB/xdg-data"

h "S15 store checkout placed inside the code repo"
git -C "$LAB/app" worktree add -q "$LAB/app-wt-d" -b feat/d; cd "$LAB/app-wt-d"
git clone -q "$LAB/stores/team-specs" store-checkout
echo "plain folder in repo -> git status: [$(git status --porcelain | tr '\n' ' ')]"
rm -rf store-checkout; mkdir -p openspec/.local && echo '*' > openspec/.local/.gitignore
git clone -q "$LAB/stores/team-specs" openspec/.local/store
os store bind openspec/.local/store --json | jq -c '{path, changed}'
echo "inside openspec/.local -> git status: [$(git status --porcelain | tr '\n' ' ')]"
os new change change-in-d >/dev/null 2>&1; os list --json | jq -c '{root: .root.path, changes: [.changes[].name]}'
cd openspec/.local/store && echo "from inside nested checkout: $(os list --json | jq -c '.root | {path, source}')"

h "S16 bad config values fail closed"
mkdir -p "$LAB/bad1/openspec" "$LAB/bad2/openspec"
printf 'store:\n  id: team-specs\n  checkout: isolated\n' > "$LAB/bad1/openspec/config.yaml"
printf 'store:\n  checkout: dedicated\n' > "$LAB/bad2/openspec/config.yaml"
cd "$LAB/bad1"; os list --json | jq -c '.status[0] | {code, message}'
cd "$LAB/bad2"; os list --json | jq -c '.status[0] | {code, message}'

h "S17 init installs integrations in an unbound dedicated project"
git -C "$LAB/app" worktree add -q "$LAB/app-wt-e" -b feat/e; cd "$LAB/app-wt-e"
os init --tools claude --scope project >/dev/null 2>&1; echo "init exit: $?"; ls -d .claude/skills/openspec* 2>/dev/null | head -3
