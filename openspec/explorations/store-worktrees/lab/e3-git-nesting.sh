#!/bin/bash
# E3: how git treats a planning checkout nested inside a code worktree.
L=$(mktemp -d)/e3; mkdir -p "$L"; cd "$L"
export GIT_AUTHOR_NAME=lab GIT_AUTHOR_EMAIL=lab@example.com GIT_COMMITTER_NAME=lab GIT_COMMITTER_EMAIL=lab@example.com
git init -q -b main plan && (cd plan && mkdir -p openspec/specs && echo x > openspec/specs/a.md && git add -A && git commit -qm init)
git init -q -b main app && (cd app && echo ".planning/" > .gitignore && git add -A && git commit -qm init && git worktree add -q ../wt-a -b feat-a && git worktree add -q ../wt-b -b feat-b && git worktree add -q ../wt-c -b feat-c)
git -C plan worktree add -q "$L/wt-a/.planning" -b feat-a
echo "code repo status lines with nested ignored checkout: $(git -C wt-a status --short | wc -l | tr -d ' ')"
echo draft > wt-a/.planning/openspec/specs/uncommitted.md
(cd wt-a && git clean -fdx >/dev/null; echo "after git clean -fdx, nested checkout still there: $(ls .planning/openspec/specs | tr '\n' ' ')")
(cd app && git worktree remove ../wt-a; echo "git worktree remove with UNCOMMITTED plan files: exit=$? (no warning; drafts are gone)")
git -C plan worktree prune; echo "plan repo branches kept: $(git -C plan branch --list | tr -d '\n')"
(cd wt-b && git -C ../plan worktree add -q "$PWD/not-ignored" -b feat-b && git add -A 2>&1 | head -1)
git clone -q plan wt-c/.planning && (cd wt-c/.planning && echo y > n.md && git add -A && git commit -qm "unpushed") && (cd app && git worktree remove ../wt-c; echo "remove with nested CLONE holding an unpushed commit: exit=$? (commit is gone)")
