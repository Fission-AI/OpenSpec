#!/bin/sh
# run.sh <task-id> <arm> <agent: claude|codex> <rep>: one fresh headless session.
# Copies the arm's starting tree, runs the agent in it, saves the transcript and the patch.
set -u
T="$1"; ARM="$2"; AGENT="$3"; REP="$4"; HERE="$(cd "$(dirname "$0")" && pwd)"
ID="$T.$ARM.$AGENT.$REP"; W="$LAB/runs/$ID"; OUT="$LAB/out/$ID"
[ -f "$OUT/done" ] && { echo "$ID already done"; exit 0; }
# One queue per run: a second queue that reaches the same id leaves it alone.
mkdir -p "$LAB/locks"; mkdir "$LAB/locks/$ID" 2>/dev/null || { echo "$ID is running in another queue"; exit 1; }
rm -rf "$W" "$OUT"; mkdir -p "$LAB/runs" "$OUT"
cp -cR "$LAB/base/$T/$ARM" "$W"
PROMPT=$(sh "$HERE/prompt.sh" "$T" "$ARM"); printf '%s\n' "$PROMPT" > "$OUT/prompt.txt"
BIN="$LAB/bin"   # holds an `openspec` wrapper for the current build (used by arm W)
START=$(date +%s)
if [ "$AGENT" = claude ]; then
  # No user settings, skills or MCP servers. Shell commands run sandboxed to the run folder with no network.
  (cd "$W" && PATH="$BIN:$PATH" claude -p "$PROMPT" --model "${CLAUDE_MODEL:-claude-opus-5-5}" \
     --setting-sources project,local --strict-mcp-config --settings "$HERE/claude-settings.json" \
     --permission-mode acceptEdits --disallowedTools WebFetch WebSearch \
     --output-format stream-json --verbose > "$OUT/transcript.jsonl" 2> "$OUT/stderr.txt" < /dev/null)
else
  mkdir -p "$LAB/zdot"; printf 'export PATH="%s:$PATH"\n' "$BIN" > "$LAB/zdot/.zshenv"
  cp "$LAB/zdot/.zshenv" "$LAB/zdot/.zprofile"; cp "$LAB/zdot/.zshenv" "$LAB/zdot/.zlogin"
  # A clean HOME and CODEX_HOME (only the login) keep the user's own AGENTS.md, memories and skills out.
  HOME="$LAB/home" CODEX_HOME="$LAB/codex-home" ZDOTDIR="$LAB/zdot" PATH="$BIN:$PATH" codex exec -C "$W" -m "${CODEX_MODEL:-gpt-6.2-sol}" \
     -c model_reasoning_effort=high --sandbox workspace-write --skip-git-repo-check --json "$PROMPT" \
     > "$OUT/transcript.jsonl" 2> "$OUT/stderr.txt" < /dev/null
fi
echo "exit=$? seconds=$(( $(date +%s) - START ))" > "$OUT/status.txt"
(cd "$W" && git add -A >/dev/null 2>&1 && git diff --cached --binary HEAD > "$OUT/patch.diff")
touch "$OUT/done"; echo "$ID $(cat "$OUT/status.txt") patch=$(wc -l < "$OUT/patch.diff")"
