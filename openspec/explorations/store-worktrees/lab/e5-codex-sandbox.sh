#!/bin/bash
# The lab sits under /tmp, which the sandbox normally allows, so /tmp and TMPDIR are excluded to model a real project.
# E5: what Codex's workspace-write sandbox allows for each planning layout (no model involved).
HERE=$(cd "$(dirname "$0")" && pwd); L=$HERE/e5; rm -rf "$L"; mkdir -p "$L"; cd "$L"
export GIT_AUTHOR_NAME=lab GIT_AUTHOR_EMAIL=lab@example.com GIT_COMMITTER_NAME=lab GIT_COMMITTER_EMAIL=lab@example.com
git init -q -b main plan && (cd plan && mkdir -p openspec/specs && echo x > openspec/specs/a.md && git add -A && git commit -qm init)
git init -q -b main app && (cd app && echo '.planning/' > .gitignore && git add -A && git commit -qm init && git worktree add -q ../wt-wt -b f1 && git worktree add -q ../wt-clone -b f2 && git worktree add -q ../wt-none -b f3)
git -C plan worktree add -q "$L/wt-wt/.planning" -b f1
git clone -q plan wt-clone/.planning
sb() { ( cd "$1" && shift && codex sandbox -c 'sandbox_mode="workspace-write"' -c 'sandbox_workspace_write.exclude_slash_tmp=true' -c 'sandbox_workspace_write.exclude_tmpdir_env_var=true' -- bash -c "$*" >/dev/null 2>"$L/err"; rc=$?; [ $rc = 0 ] && echo ALLOWED || echo "BLOCKED ($(tail -1 "$L/err" | cut -c1-90))" ); }
echo "codex $(codex --version)"
echo "1 write code file in worktree:                   $(sb wt-wt 'echo a > code.txt')"
echo "2 write plan file, nested linked worktree:       $(sb wt-wt 'mkdir -p .planning/openspec/changes/x && echo a > .planning/openspec/changes/x/proposal.md')"
echo "3 git commit, nested linked worktree:            $(sb wt-wt 'cd .planning && git add -A && git commit -qm plan')"
echo "4 write plan file, nested clone:                 $(sb wt-clone 'mkdir -p .planning/openspec/changes/x && echo a > .planning/openspec/changes/x/proposal.md')"
echo "5 git commit, nested clone:                      $(sb wt-clone 'cd .planning && git add -A && git commit -qm plan')"
echo "6 git commit of code in the code worktree:       $(sb wt-wt 'git add code.txt && git commit -qm code')"
echo "7 write plan file in external store checkout:    $(sb wt-none "echo a > '$L/plan/openspec/specs/b.md'")"
echo "8 create the nested worktree from external repo: $(sb wt-none "git -C '$L/plan' worktree add -q '$L/wt-none/.planning' -b f3")"
rm -rf wt-none/.planning; git -C plan worktree prune
echo "9 create the nested checkout by clone:           $(sb wt-none "git clone -q '$L/plan' .planning")"
