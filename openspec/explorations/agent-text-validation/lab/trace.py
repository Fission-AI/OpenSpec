"""trace.py [out.csv]: per-run facts read from the session transcripts.

For every run: how many tool calls came before the first edit, how many times
the whole suite ran, whether tests ran against a stale build, and which prose
files the session opened by name.
"""
import csv, glob, json, os, re, sys

LAB = os.environ["LAB"]
PROSE_FILE = re.compile(r"(openspec/specs/[\w-]+|openspec/changes/(?:archive/)?[\w-]+|openspec/(?:work|initiatives|explorations)[\w/.-]*|"
                        r"docs(?:-lab)?/[\w/.-]+\.md|CONTRIBUTING\.md|(?:test/|openspec/work/)?AGENTS\.md|README(?:_OLD)?\.md|"
                        r"openspec-parallel-merge-plan\.md|CHANGELOG\.md|openspec/config\.yaml)")
FULL_SUITE = re.compile(r"(pnpm (run )?test\b(?! *--? *\S*test/)|vitest run(?![^|;&]*test/)|pnpm exec vitest run *($|[|;&2>]))")
VITEST = re.compile(r"vitest|pnpm (run )?test\b")
BUILD = re.compile(r"pnpm (run )?build|node build\.js|\btsc\b(?!.*--noEmit)")


def events(path, agent):
    """Yield ('edit', path) or ('cmd', command) in order."""
    for line in open(path, errors="replace"):
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if agent == "claude" and e.get("type") == "assistant":
            for c in e["message"].get("content", []):
                if c.get("type") != "tool_use":
                    continue
                i = c.get("input", {})
                if c["name"] in ("Edit", "Write", "NotebookEdit"):
                    yield "edit", i.get("file_path", "")
                elif c["name"] == "Bash":
                    yield "cmd", i.get("command", "")
                else:
                    yield "cmd", json.dumps(i)
        elif agent == "codex" and e.get("type") == "item.completed":
            it = e["item"]
            if it.get("type") == "file_change":
                for ch in it.get("changes", []):
                    yield "edit", ch.get("path", "")
            elif it.get("type") == "command_execution":
                yield "cmd", it.get("command", "")


rows = []
for d in sorted(glob.glob(f"{LAB}/out/*/")):
    run = os.path.basename(d.rstrip("/"))
    if not os.path.exists(d + "done"):
        continue
    agent = run.split(".")[2]
    before_edit, edited, suites, builds, stale, vitests = 0, False, 0, 0, 0, 0
    src_dirty = False
    prose = set()
    for kind, val in events(d + "transcript.jsonl", agent):
        rel = val.split(f"/runs/{run}/")[-1]
        if kind == "edit":
            edited = True
            if rel.startswith("src/"):
                src_dirty = True
            continue
        if not edited:
            before_edit += 1
        # Count a path only if it exists in the full parent tree, so paths from an
        # issue's reproduction steps (openspec/specs/doomed) and files the session
        # created itself are left out.
        task_base = f"{LAB}/base/{run.split('.')[0]}"
        full = f"{task_base}/A" if os.path.isdir(f"{task_base}/A") else f"{task_base}/full"
        prose.update(m.group(1) for m in PROSE_FILE.finditer(val) if os.path.exists(f"{full}/{m.group(1)}"))
        # A shell command can edit src too (sed -i, python, apply_patch).
        if re.search(r"(sed -i|perl -[0-9]*pi|apply_patch|open\(p, *'w'\)|>\s*src/)", val) and "src/" in val:
            edited, src_dirty = True, True
        if BUILD.search(val):
            builds += 1
            src_dirty = False
        if VITEST.search(val):
            vitests += 1
            if FULL_SUITE.search(val):
                suites += 1
            # CLI and e2e tests run dist/, so they see a stale build.
            if src_dirty and (FULL_SUITE.search(val) or "cli-e2e" in val) and not BUILD.search(val):
                stale += 1
    rows.append({"run": run, "calls_before_first_edit": before_edit, "test_commands": vitests, "full_suite_runs": suites,
                 "builds": builds, "tests_on_stale_build": stale,
                 "prose_opened": " ".join(sorted(prose))})

if len(sys.argv) > 1 and rows:
    with open(sys.argv[1], "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
for r in rows:
    print(r["run"], r["calls_before_first_edit"], r["full_suite_runs"], r["builds"], r["tests_on_stale_build"], r["prose_opened"][:150])
