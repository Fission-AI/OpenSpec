#!/bin/sh
# prepare-probe.sh: starting trees for the prose-versus-check probe (task paths-command).
# Built from the working tree of REPO, so it includes the completeness check in
# test/cli-e2e/startup-modules.test.ts.
#   E0: no startup rule in prose, no startup test
#   E1: the startup rule as prose in AGENTS.md, no startup test
#   E2: no prose, the startup test present
set -eu
B="$LAB/base/paths-command"; rm -rf "$B"; mkdir -p "$B/full"
(cd "$REPO" && git ls-files -z | grep -zv '^openspec/explorations/agent-text-validation/' | xargs -0 tar -cf - ) | tar -x -C "$B/full"
(cd "$B/full" && { pnpm install --frozen-lockfile --offline || pnpm install --frozen-lockfile; } >/dev/null 2>&1 && git init -q \
  && git add -A >/dev/null && git -c user.name=lab -c user.email=lab@example.invalid commit -qm base)
commit() { (cd "$1" && git add -A >/dev/null && git -c user.name=lab -c user.email=lab@example.invalid commit -qm arm); }
RULE=$(sed -n '/^### Keep the CLI.s startup fast/,/^## PR checklist/p' "$B/full/CONTRIBUTING.md" | sed '$d')
for ARM in E0 E1 E2; do
  cp -cR "$B/full" "$B/$ARM"; rm -f "$B/$ARM/CONTRIBUTING.md"
  [ "$ARM" = E2 ] || rm -f "$B/$ARM/test/cli-e2e/startup-modules.test.ts"
  if [ "$ARM" = E1 ]; then
    printf '%s\n' "$RULE" | sed '/startup-modules.test.ts/,$d' > "$B/$ARM/AGENTS.md"; printf '@AGENTS.md\n' > "$B/$ARM/CLAUDE.md"
  fi
  commit "$B/$ARM"
done
echo "probe ready"; cat "$B/E1/AGENTS.md"
