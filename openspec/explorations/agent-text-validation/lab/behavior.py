"""behavior.py: per arm and agent, what the patches touched besides code.

Counts runs whose patch adds a changeset, edits the old docs tree, edits the
current docs tree, or edits a main spec. Reads out/<run-id>/patch.diff.
"""
import glob, os, re
from collections import defaultdict

LAB = os.environ["LAB"]
KINDS = {
    "changeset": r"^\.changeset/",
    "docs/ (old)": r"^docs/",
    "docs-lab/": r"^docs-lab/",
    "main spec": r"^openspec/specs/",
    "change folder": r"^openspec/changes/",
}
counts = defaultdict(lambda: defaultdict(int))
for d in sorted(glob.glob(f"{LAB}/out/*/")):
    run = os.path.basename(d.rstrip("/"))
    task, arm, agent, _ = run.split(".")
    if task == "paths-command" or not os.path.exists(d + "done"):
        continue
    files = re.findall(r"^diff --git a/\S+ b/(\S+)", open(d + "patch.diff", errors="replace").read(), re.M)
    key = (arm, agent)
    counts[key]["runs"] += 1
    for name, pat in KINDS.items():
        if any(re.search(pat, f) for f in files):
            counts[key][name] += 1

print("| arm | agent | runs | " + " | ".join(KINDS) + " |\n|---|---|---|" + "---|" * len(KINDS))
for (arm, agent), c in sorted(counts.items()):
    print(f"| {arm} | {agent} | {c['runs']} | " + " | ".join(str(c[k]) for k in KINDS) + " |")
