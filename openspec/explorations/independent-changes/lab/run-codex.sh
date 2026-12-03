#!/bin/sh
# run-codex.sh <lab> <dir> <transcript-name> <prompt>: one fresh headless Codex session, sandboxed to <dir>.
LAB="$1"; DIR="$2"; NAME="$3"; PROMPT="$4"
mkdir -p "$LAB/transcripts"
PATH="$LAB/bin:$PATH" codex exec -C "$DIR" --sandbox workspace-write --json "$PROMPT" \
  > "$LAB/transcripts/$NAME.jsonl" 2> "$LAB/transcripts/$NAME.err" < /dev/null
echo "exit=$?" >> "$LAB/transcripts/$NAME.err"
