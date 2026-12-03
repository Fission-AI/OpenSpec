#!/usr/bin/env python3
"""Condense a headless agent transcript (Claude stream-json or Codex --json)
into readable Markdown: every assistant message, every tool call, and the head
of every tool result. Machine-specific paths are replaced.

usage: condense-transcript.py <transcript.jsonl> <lab-dir> [<title>]
"""
import json, os, re, sys

path, lab = sys.argv[1], os.path.realpath(sys.argv[2])
title = sys.argv[3] if len(sys.argv) > 3 else os.path.basename(path)
home = os.path.expanduser("~")
LIMIT = 700

def scrub(text):
    text = text.replace(lab, "<lab>").replace(lab.replace("/private", "", 1), "<lab>")
    text = re.sub(r"/(?:private/)?tmp/claude-\d+/[^\s\"']*scratchpad", "<scratch>", text)
    text = text.replace(home, "~").replace(os.path.basename(home), "<user>")
    text = re.sub(r"-private-tmp-claude-\d+-[\w-]*", "<scratch>", text)
    # SCRUB="word,word": anything else from the real machine that a session printed.
    for word in filter(None, os.environ.get("SCRUB", "").split(",")):
        text = text.replace(word, "<redacted>")
    return text

def clip(text):
    text = scrub(text).strip()
    return text if len(text) <= LIMIT else text[:LIMIT] + f"\n... ({len(text) - LIMIT} more characters)"

def block(label, body):
    print(f"**{label}**\n\n```\n{body}\n```\n")

print(f"# {scrub(title)}\n")
for line in open(path):
    try:
        e = json.loads(line)
    except ValueError:
        continue
    kind = e.get("type")
    if kind == "assistant":
        for part in e["message"].get("content", []):
            if part.get("type") == "text" and part["text"].strip():
                print(scrub(part["text"]).strip() + "\n")
            elif part.get("type") == "tool_use":
                inp = part.get("input", {})
                body = inp.get("command") or inp.get("file_path") or inp.get("pattern") or inp.get("skill") or json.dumps(inp)
                block(f"tool: {part.get('name')}", clip(str(body)))
    elif kind == "user":
        content = e["message"].get("content")
        if isinstance(content, list):
            for part in content:
                if part.get("type") == "tool_result":
                    c = part.get("content")
                    if isinstance(c, list):
                        c = "\n".join(x.get("text", "") for x in c if isinstance(x, dict))
                    # Skill bodies are in the repo already; do not repeat them.
                    if isinstance(c, str) and c.strip() and "Base directory for this skill" not in c:
                        block("result", clip(c))
    elif kind == "result":
        print(f"---\n\nturns: {e.get('num_turns')}, duration: {round((e.get('duration_ms') or 0) / 1000)}s\n")
    elif kind == "item.completed":
        item = e.get("item", {})
        t = item.get("type")
        if t == "agent_message":
            print(scrub(item.get("text", "")).strip() + "\n")
        elif t == "command_execution":
            block("tool: shell", clip(item.get("command", "")))
            out = item.get("aggregated_output") or ""
            if out.strip():
                block(f"result (exit {item.get('exit_code')})", clip(out))
        elif t == "file_change":
            block("tool: edit files", clip("\n".join(c.get("path", "") for c in item.get("changes", []))))
