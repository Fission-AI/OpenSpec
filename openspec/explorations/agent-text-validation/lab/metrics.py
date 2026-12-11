"""metrics.py <run-id>: read one transcript and write out/<run-id>/metrics.json.

Records cost, tokens, time, tool calls, and which prose the session opened.
Works for Claude Code stream-json and Codex --json transcripts.
"""
import json, os, re, sys

LAB = os.environ["LAB"]
PROSE = {
    "specs": r"openspec/specs",
    "changes": r"openspec/changes",
    "planning": r"openspec/(explorations|initiatives|work)",
    "docs": r"\bdocs(-lab)?/",
    "agents_md": r"AGENTS\.md|CLAUDE\.md",
    "contributing": r"CONTRIBUTING\.md",
    "changelog": r"CHANGELOG\.md",
    "skills": r"(\.claude|\.agents)/skills|\bskills/openspec",
}
OUTSIDE = re.compile(r"/Users/[^\s\"']+")


def main(run_id):
    out = f"{LAB}/out/{run_id}"
    agent = run_id.split(".")[2]
    calls, text = [], []
    m = {"run": run_id, "cost_usd": None, "input_tokens": 0, "cached_tokens": 0, "output_tokens": 0,
         "turns": 0, "tool_calls": 0, "skills_used": []}
    for line in open(f"{out}/transcript.jsonl", errors="replace"):
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if agent == "claude":
            if e.get("type") == "assistant":
                for c in e["message"].get("content", []):
                    if c.get("type") == "tool_use":
                        calls.append(json.dumps(c.get("input", {})))
                        if c["name"] == "Skill":
                            m["skills_used"].append(c["input"].get("skill"))
                    elif c.get("type") == "text":
                        text.append(c["text"])
            elif e.get("type") == "result":
                # A session emits a result record each time it stops, and resumes when a
                # background command finishes. Cost, API time and modelUsage are running
                # totals, so the last record wins. Turns are per record.
                mu = e.get("modelUsage", {}).values()
                m.update(cost_usd=e.get("total_cost_usd"), turns=m["turns"] + e.get("num_turns", 0),
                         api_seconds=round(e.get("duration_api_ms", 0) / 1000),
                         input_tokens=sum(u.get("inputTokens", 0) + u.get("cacheCreationInputTokens", 0) for u in mu),
                         cached_tokens=sum(u.get("cacheReadInputTokens", 0) for u in mu),
                         output_tokens=sum(u.get("outputTokens", 0) for u in mu),
                         permission_denials=m.get("permission_denials", 0) + len(e.get("permission_denials", [])))
        else:
            if e.get("type") == "item.completed":
                it = e["item"]
                if it.get("type") == "command_execution":
                    calls.append(it.get("command", ""))
                elif it.get("type") in ("file_change", "mcp_tool_call", "web_search"):
                    calls.append(json.dumps(it))
                elif it.get("type") == "agent_message":
                    text.append(it.get("text", ""))
            elif e.get("type") == "turn.completed":
                u = e.get("usage", {})
                m["turns"] += 1
                m["input_tokens"] += u.get("input_tokens", 0) - u.get("cached_input_tokens", 0)
                m["cached_tokens"] += u.get("cached_input_tokens", 0)
                m["output_tokens"] += u.get("output_tokens", 0)
    m["tool_calls"] = len(calls)
    blob = "\n".join(calls)
    m["prose_touched"] = {k: len(re.findall(v, blob)) for k, v in PROSE.items()}
    if agent == "codex":
        m["skills_used"] = sorted(set(re.findall(r"skills/(openspec[\w-]*)/SKILL\.md", blob)))
    # Paths outside the run folder: a check that no session went looking for the real fix.
    m["outside_paths"] = sorted({p for p in OUTSIDE.findall(blob) if "/scratchpad/lab/" not in p})[:10]
    st = open(f"{out}/status.txt").read() if os.path.exists(f"{out}/status.txt") else ""
    s = re.search(r"exit=(\d+) seconds=(\d+)", st)
    m["exit"], m["seconds"] = (int(s.group(1)), int(s.group(2))) if s else (None, None)
    m["final_message"] = (text[-1] if text else "")[:1500]
    json.dump(m, open(f"{out}/metrics.json", "w"), indent=1)


if __name__ == "__main__":
    main(sys.argv[1])
