"""aggregate.py [out.csv]: one row per run, then per-arm and per-task summaries.

Reads out/<run-id>/{score,metrics,judge-*}.json from LAB. The CSV is the
record committed under results/; the printed tables are what README.md quotes.
"""
import csv, glob, json, os, statistics as st, sys
from collections import defaultdict

from resolution import resolved

LAB = os.environ["LAB"]


def load(path):
    try:
        return json.load(open(path))
    except Exception:
        return {}


rows = []
for d in sorted(glob.glob(f"{LAB}/out/*/")):
    s, m = load(d + "score.json"), load(d + "metrics.json")
    if not s or "task" not in s:
        continue
    judges = [load(p) for p in glob.glob(d + "judge-*.json")]
    overall = [j["overall"] for j in judges if isinstance(j.get("overall"), (int, float))]
    pick = lambda k: [j[k] for j in judges if isinstance(j.get(k), (int, float))]
    mean = lambda xs: round(st.mean(xs), 2) if xs else None
    prose = m.get("prose_touched", {})
    hidden_broken = s["hidden_already_passing_broken"]
    rows.append({
        "run": s["run"], "task": s["task"], "arm": s["arm"], "agent": s["agent"], "rep": s["rep"],
        "resolved": int(resolved(s["build_ok"], s["f2p_pass"], s["f2p_total"], hidden_broken, s["regressions"])),
        "f2p_pass": s["f2p_pass"], "f2p_total": s["f2p_total"],
        "f2p_share": round(s["f2p_pass"] / s["f2p_total"], 3) if s["f2p_total"] else None,
        "hidden_broken": hidden_broken,
        "regressions": s["regressions"], "build_ok": int(s["build_ok"]),
        "quality": mean(overall), "fit": mean(pick("requirement_fit")), "scope": mean(pick("scope")),
        "maintainability": mean(pick("maintainability")), "tests_score": mean(pick("tests")),
        "weakened_tests": int(any(j.get("weakened_tests") is True for j in judges)),
        "code_lines_added": s["code_lines_added"], "src_files": s["src_files"], "test_files": s["test_files"],
        "prose_files_edited": len(s["prose_files"]),
        "cost_usd": m.get("cost_usd"), "seconds": m.get("seconds"), "tool_calls": m.get("tool_calls"),
        "input_tokens": m.get("input_tokens"), "cached_tokens": m.get("cached_tokens"), "output_tokens": m.get("output_tokens"),
        "read_specs": int(prose.get("specs", 0) > 0), "read_changes": int(prose.get("changes", 0) > 0),
        "read_docs": int(prose.get("docs", 0) > 0), "read_agents_md": int(prose.get("agents_md", 0) > 0),
        "read_contributing": int(prose.get("contributing", 0) > 0),
        "skills_used": " ".join(m.get("skills_used") or []), "exit": m.get("exit"),
    })

if len(sys.argv) > 1 and rows:
    with open(sys.argv[1], "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader(); w.writerows(rows)


def avg(xs, nd=2):
    xs = [x for x in xs if x is not None]
    return round(st.mean(xs), nd) if xs else "-"


def table(title, keyfn, order=None):
    groups = defaultdict(list)
    for r in rows:
        groups[keyfn(r)].append(r)
    print(f"\n## {title}\n")
    print("| group | n | resolved | f2p share | regress | quality | fit | scope | $ | min | tool calls | out tok (k) | read specs |")
    print("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    for k in (order or sorted(groups)):
        g = groups.get(k)
        if not g:
            continue
        print(f"| {k} | {len(g)} | {avg([r['resolved'] for r in g])} | {avg([r['f2p_share'] for r in g])} | "
              f"{avg([r['regressions'] + r['hidden_broken'] for r in g])} | {avg([r['quality'] for r in g])} | {avg([r['fit'] for r in g])} | "
              f"{avg([r['scope'] for r in g])} | {avg([r['cost_usd'] for r in g])} | {avg([r['seconds'] / 60 if r['seconds'] else None for r in g], 1)} | "
              f"{avg([r['tool_calls'] for r in g], 0)} | {avg([r['output_tokens'] / 1000 if r['output_tokens'] else None for r in g], 1)} | "
              f"{avg([r['read_specs'] for r in g])} |")


table("By arm", lambda r: r["arm"])
table("By arm and agent", lambda r: f"{r['arm']} {r['agent']}")
table("By task", lambda r: r["task"])
table("By task and arm", lambda r: f"{r['task']} {r['arm']}")
