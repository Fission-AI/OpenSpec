#!/bin/sh
# run-codex.sh <lab> <dir> <transcript-name> <prompt>: one fresh headless Codex session, sandboxed to <dir>.
# Codex runs each command in a login shell, which puts the machine's installed
# openspec ahead of the lab build. ZDOTDIR points zsh at a profile that puts
# the lab's bin folder back in front.
LAB="$1"; DIR="$2"; NAME="$3"; PROMPT="$4"
mkdir -p "$LAB/transcripts" "$LAB/zdot"
printf 'export PATH="%s/bin:$PATH"\n' "$LAB" > "$LAB/zdot/.zshenv"
cp "$LAB/zdot/.zshenv" "$LAB/zdot/.zprofile"; cp "$LAB/zdot/.zshenv" "$LAB/zdot/.zlogin"
ZDOTDIR="$LAB/zdot" PATH="$LAB/bin:$PATH" codex exec -C "$DIR" --sandbox workspace-write --json "$PROMPT" \
  > "$LAB/transcripts/$NAME.jsonl" 2> "$LAB/transcripts/$NAME.err" < /dev/null
echo "exit=$?" >> "$LAB/transcripts/$NAME.err"
