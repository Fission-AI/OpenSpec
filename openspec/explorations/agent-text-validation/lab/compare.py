"""compare.py <runs.csv>: paired comparison of every arm against arm A.

A cell is one (task, agent). Each arm's value in a cell is the mean of its
repetitions. An arm is compared with A only on cells where both exist, so
tasks of different difficulty never tilt the result. The noise floor is A
repetition 1 against A repetition 2 on the same cells.
"""
import csv, statistics as st, sys
from collections import defaultdict

rows = list(csv.DictReader(open(sys.argv[1])))
num = lambda v: float(v) if v not in ("", "None", None) else None
METRICS = ["f2p_share", "resolved", "quality", "fit", "scope", "maintainability", "broken", "output_tokens", "tool_calls", "cost_usd"]

cells = defaultdict(lambda: defaultdict(list))   # (task, agent) -> arm -> [row]
for r in rows:
    r["broken"] = str((num(r["regressions"]) or 0) + (num(r["hidden_broken"]) or 0))
    cells[(r["task"], r["agent"])][r["arm"]].append(r)
    if r["arm"] == "A":
        cells[(r["task"], r["agent"])][f"A.rep{r['rep']}"].append(r)


def cell_mean(rs, k):
    xs = [num(r[k]) for r in rs if num(r[k]) is not None]
    return st.mean(xs) if xs else None


def paired(arm, base, agent=None):
    out = {}
    for k in METRICS:
        pairs = []
        for (task, ag), arms in cells.items():
            if agent and ag != agent:
                continue
            if arm in arms and base in arms:
                a, b = cell_mean(arms[arm], k), cell_mean(arms[base], k)
                if a is not None and b is not None:
                    pairs.append((a, b))
        if not pairs:
            out[k] = None
            continue
        d = [a - b for a, b in pairs]
        out[k] = {"n": len(pairs), "arm": st.mean(a for a, _ in pairs), "base": st.mean(b for _, b in pairs),
                  "delta": st.mean(d), "better": sum(x > 1e-9 for x in d), "worse": sum(x < -1e-9 for x in d)}
    return out


def show(title, arm, base, agent=None):
    p = paired(arm, base, agent)
    if not p["f2p_share"]:
        return
    f, q, t, c = p["f2p_share"], p["quality"], p["output_tokens"], p["cost_usd"]
    ratio = lambda m: f"{m['arm'] / m['base']:.2f}x" if m and m["base"] else "-"
    qs = f"{q['arm']:.2f} vs {q['base']:.2f} ({q['delta']:+.2f}; {q['better']} up, {q['worse']} down)" if q else "-"
    print(f"| {title} | {f['n']} | {f['arm']:.2f} vs {f['base']:.2f} ({f['delta']:+.2f}; {f['better']} up, {f['worse']} down) | "
          f"{p['resolved']['arm']:.2f} vs {p['resolved']['base']:.2f} | {qs} | "
          f"{p['broken']['arm']:.1f} vs {p['broken']['base']:.1f} | {ratio(t)} | {ratio(p['tool_calls'])} | {ratio(c)} |")


HEAD = ("| comparison | cells | hidden-test share | resolved | blind quality | tests broken | output tokens | tool calls | cost (Claude) |\n"
        "|---|---|---|---|---|---|---|---|---|")
NAMES = {"C": "C prose removed", "N": "N prose and comments removed", "D": "D concise guide, no other prose",
         "F": "F pointer file", "W": "W OpenSpec workflow", "P": "P proposal provided"}
for agent in (None, "claude", "codex"):
    print(f"\n### {'Both agents' if not agent else agent}\n\n{HEAD}")
    show("noise floor: A run 2 vs A run 1", "A.rep2", "A.rep1", agent)
    for arm, name in NAMES.items():
        show(f"{name} vs A", arm, "A", agent)
    show("N vs C (comments only)", "N", "C", agent)
    show("D vs C (guide only)", "D", "C", agent)
