#!/bin/bash
# E1 + E2. RELEASED=1 runs the published 2.3.0 CLI (today); without it, the build in <openspec-repo> (prototype).
# Run: [RELEASED=1] bash e1-today.sh <openspec-repo>
REPO=${1:?path to openspec repo}; L=$(mktemp -d)/e1; mkdir -p "$L"; cd "$L"
export XDG_DATA_HOME=$L/xdg-data XDG_CONFIG_HOME=$L/xdg-config OPENSPEC_TELEMETRY=0 DO_NOT_TRACK=1 CI=1
export GIT_AUTHOR_NAME=lab GIT_AUTHOR_EMAIL=lab@example.com GIT_COMMITTER_NAME=lab GIT_COMMITTER_EMAIL=lab@example.com
openspec() { if [ -n "${RELEASED:-}" ]; then npx -y @fission-ai/openspec@2.3.0 "$@"; else node "$REPO/bin/openspec.js" "$@"; fi; }
openspec store setup team-specs --path "$L/stores/team-specs" >/dev/null 2>&1
mkdir app && cd app && git init -q -b main && mkdir openspec && echo "store: team-specs" > openspec/config.yaml && git add -A && git commit -qm init
git worktree add -q ../wt-a -b feat-a && git worktree add -q ../wt-b -b feat-b
echo "== E1: the same change id from two code worktrees lands in one checkout"
(cd ../wt-a && openspec new change add-login 2>&1 | tail -3)
(cd ../wt-b && openspec new change add-login 2>&1 | tail -1)
echo "== E2 (#1714): inside store worktree B, --store writes to the registered checkout A"
git -C ../stores/team-specs add -A; git -C ../stores/team-specs commit -qm wip
git -C ../stores/team-specs worktree add -q ../team-specs-b -b plan-b
(cd ../stores/team-specs-b && openspec new change from-b --store team-specs 2>&1 | grep Created)
