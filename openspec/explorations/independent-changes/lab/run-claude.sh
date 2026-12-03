#!/bin/sh
# run-claude.sh <lab> <dir> <transcript-name> <prompt>: one fresh headless Claude Code session.
# User-level settings, skills and MCP servers are left out, so the session only
# has the skills installed in <dir>.
LAB="$1"; DIR="$2"; NAME="$3"; PROMPT="$4"
mkdir -p "$LAB/transcripts"
cd "$DIR" && PATH="$LAB/bin:$PATH" claude -p "$PROMPT" --model "${MODEL:-sonnet}" --setting-sources project,local --strict-mcp-config \
  --permission-mode acceptEdits \
  --allowedTools "Bash(openspec:*)" "Bash(git:*)" "Bash(ls:*)" "Bash(cat:*)" "Bash(node:*)" "Bash(gh:*)" "Bash(mkdir:*)" "Bash(cp:*)" "Bash(diff:*)" "Bash(grep:*)" Read Write Edit Glob Grep Skill \
  --output-format stream-json --verbose > "$LAB/transcripts/$NAME.jsonl" 2> "$LAB/transcripts/$NAME.err"
echo "exit=$?" >> "$LAB/transcripts/$NAME.err"
