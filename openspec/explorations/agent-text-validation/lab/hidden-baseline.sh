#!/bin/sh
# hidden-baseline.sh <task-id>: run the real fix's test files against the unfixed parent.
# Tests that already pass here are not evidence of a fix, so score.py leaves them out of fail-to-pass.
set -eu
T="$1"; HERE="$(cd "$(dirname "$0")" && pwd)"; B="$LAB/base/$T"
FIX=$(jq -r ".[]|select(.id==\"$T\").fix" "$HERE/tasks.json")
rm -rf "$B/hb"; cp -cR "$B/A" "$B/hb"
while read -r f; do mkdir -p "$B/hb/$(dirname "$f")"; git -C "$REPO" show "$FIX:$f" > "$B/hb/$f"; done < "$B/hidden-tests.txt"
(cd "$B/hb" && pnpm exec vitest run $(tr '\n' ' ' < "$B/hidden-tests.txt") --reporter=json --outputFile="$B/suite-hidden-on-parent.json" >/dev/null 2>&1 || true)
rm -rf "$B/hb"; echo "$T hidden-on-parent: $(jq -c '[.numPassedTests,.numFailedTests]' "$B/suite-hidden-on-parent.json")"
