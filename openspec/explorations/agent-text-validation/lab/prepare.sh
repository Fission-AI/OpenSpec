#!/bin/sh
# prepare.sh <task-id>: build the starting tree for every arm of one task.
# Needs REPO (this checkout) and LAB (a scratch folder outside any git repo).
set -eu
T="$1"; HERE="$(cd "$(dirname "$0")" && pwd)"
FIX=$(jq -r ".[]|select(.id==\"$T\").fix" "$HERE/tasks.json")
PARENT=$(git -C "$REPO" rev-parse "$FIX^")
B="$LAB/base/$T"; rm -rf "$B"; mkdir -p "$B/A"

suite() { # suite <dir> <out.json>
  (cd "$1" && pnpm exec vitest run --reporter=json --outputFile="$2" >/dev/null 2>&1 || true)
}
commit() { (cd "$1" && git add -A >/dev/null && git -c user.name=lab -c user.email=lab@example.invalid commit -qm base); }

# A: the parent commit, with no history.
git -C "$REPO" archive "$PARENT" | tar -x -C "$B/A"
(cd "$B/A" && { pnpm install --frozen-lockfile --offline || pnpm install --frozen-lockfile; } >/dev/null 2>&1 && git init -q)
commit "$B/A"
git -C "$REPO" diff --name-only "$PARENT" "$FIX" -- test | grep '\.test\.ts$' > "$B/hidden-tests.txt"
suite "$B/A" "$B/suite-A.json"

# ref: the real fix, for the regression baseline.
cp -cR "$B/A" "$B/ref"
(cd "$B/ref" && git -C "$REPO" diff "$PARENT" "$FIX" | git apply && pnpm build >/dev/null 2>&1)
suite "$B/ref" "$B/suite-ref.json"

# C: prose removed, plus the tests that only pass because that prose exists.
cp -cR "$B/A" "$B/C"
(cd "$B/C" && rm -rf openspec docs docs-lab .agents AGENTS.md test/AGENTS.md CONTRIBUTING.md CHANGELOG.md \
   README_OLD.md openspec-parallel-merge-plan.md install.md SECURITY.md MAINTAINERS.md .github/PULL_REQUEST_TEMPLATE.md)
suite "$B/C" "$B/suite-C0.json"
python3 "$HERE/failing-files.py" "$B/suite-A.json" "$B/suite-C0.json" "$B/C" > "$B/C-removed-tests.txt"
(cd "$B/C" && xargs rm -f < "$B/C-removed-tests.txt")
commit "$B/C"

# N: C with comments stripped from src/.
cp -cR "$B/C" "$B/N"
(cd "$B/N" && node "$HERE/strip-comments.mjs" src && pnpm build >/dev/null 2>&1)
commit "$B/N"

# D: C plus the concise guide. F: A plus the pointer file.
cp -cR "$B/C" "$B/D"; cp "$HERE/arm-d-AGENTS.md" "$B/D/AGENTS.md"; printf '@AGENTS.md\n' > "$B/D/CLAUDE.md"; commit "$B/D"
cp -cR "$B/A" "$B/F"; cp "$HERE/arm-f-AGENTS.md" "$B/F/AGENTS.md"; printf '@AGENTS.md\n' > "$B/F/CLAUDE.md"; commit "$B/F"

# W: A plus the current OpenSpec skills, where each agent looks for them.
cp -cR "$B/A" "$B/W"
mkdir -p "$B/W/.claude/skills" "$B/W/.agents/skills"
for s in "$REPO"/skills/openspec*; do cp -R "$s" "$B/W/.claude/skills/"; cp -R "$s" "$B/W/.agents/skills/"; done
(cd "$B/W" && git add -Af .claude .agents >/dev/null); commit "$B/W"

# P: A plus the proposal the real change shipped with, when it shipped one.
if git -C "$REPO" diff --name-only "$PARENT" "$FIX" -- openspec/changes | grep -q .; then
  cp -cR "$B/A" "$B/P"
  (cd "$B/P" && git -C "$REPO" diff "$PARENT" "$FIX" -- openspec/changes | git apply); commit "$B/P"
fi
echo "$T ready: $(ls "$B" | tr '\n' ' ')"
