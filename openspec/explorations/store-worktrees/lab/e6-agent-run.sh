#!/bin/bash
# Usage: e6-run.sh <nested|external> <step-name> "<prompt>"   (fresh Claude Code session each call)
HERE=$(cd "$(dirname "$0")" && pwd); L=$HERE/e6
cd "$L/$1/wt-1" || exit 1
PATH="$L/bin:$PATH" claude -p "$3" --model sonnet --permission-mode acceptEdits \
  --allowedTools "Bash(openspec:*)" "Bash(git:*)" "Skill" $EXTRA --output-format stream-json --verbose \
  > "$L/$1-$2.jsonl" 2> "$L/$1-$2.err"
echo "done $1 $2 exit=$?"
