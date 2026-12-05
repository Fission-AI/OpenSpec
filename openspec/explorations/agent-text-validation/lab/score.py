"""score.py <run-id>: score one run in a clean copy of the full parent tree.

The agent's patch is applied to arm A's starting tree (never the agent's own
folder), the test files the real fix touched are overwritten with the real
fix's version, the CLI is rebuilt, and the whole suite runs once. Writes
out/<run-id>/score.json.
"""
import json, os, re, shutil, subprocess, sys

from resolution import resolved

LAB, REPO = os.environ["LAB"], os.environ["REPO"]
HERE = os.path.dirname(os.path.abspath(__file__))
PROSE = re.compile(r"^(openspec/|docs/|docs-lab/|\.agents/|\.claude/|\.changeset/|[^/]+\.md$|test/AGENTS\.md)")


def sh(cmd, cwd, **kw):
    return subprocess.run(cmd, cwd=cwd, shell=True, capture_output=True, text=True, **kw)


def tests(path):
    """{(file, full test name): passed} from a vitest JSON report."""
    out = {}
    for f in json.load(open(path))["testResults"]:
        name = f["name"].split("/test/", 1)[1]
        for a in f["assertionResults"]:
            out[(name, a["fullName"])] = a["status"] == "passed"
        if not f["assertionResults"]:
            out[(name, "<file failed to load>")] = False
    return out


def split_patch(text):
    """Yield (path, chunk) per file in a git diff."""
    for chunk in re.split(r"(?m)^(?=diff --git )", text):
        m = re.match(r"diff --git a/(\S+) b/(\S+)", chunk)
        if m:
            yield m.group(2), chunk


def main(run_id):
    task, arm, agent, rep = run_id.split(".")
    out = f"{LAB}/out/{run_id}"
    base = f"{LAB}/base/{task}"
    fix = next(t["fix"] for t in json.load(open(f"{HERE}/tasks.json")) if t["id"] == task)
    hidden = [l.strip() for l in open(f"{base}/hidden-tests.txt") if l.strip()]
    work = f"{LAB}/score/{run_id}"
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(f"{LAB}/score", exist_ok=True)
    sh(f'cp -cR "{base}/A" "{work}"', LAB)

    if arm == "N":
        # Arm N edits comment-stripped source, so its patch only applies to that source.
        shutil.rmtree(f"{work}/src")
        sh(f'cp -cR "{base}/N/src" "{work}/src"', LAB)
    patch = open(f"{out}/patch.diff", errors="replace").read()
    files = dict(split_patch(patch))
    # Hidden test files are replaced below, so the agent's edits to them are dropped here.
    kept = "".join(c for p, c in files.items() if p not in hidden)
    open(f"{work}/.agent.patch", "w").write(kept)
    applied = sh("git apply --whitespace=nowarn .agent.patch", work) if kept else None
    apply_ok = applied is None or applied.returncode == 0
    if not apply_ok:  # fall back to per-file so one bad hunk does not void the run
        for p, c in files.items():
            if p in hidden:
                continue
            open(f"{work}/.one.patch", "w").write(c)
            sh("git apply --whitespace=nowarn .one.patch", work)
    for h in hidden:
        os.makedirs(os.path.dirname(f"{work}/{h}"), exist_ok=True)
        open(f"{work}/{h}", "w").write(sh(f"git show {fix}:{h}", REPO).stdout)

    build = sh("pnpm build", work)
    sh(f'pnpm exec vitest run --reporter=json --outputFile="{work}/.suite.json"', work,
       env={**os.environ, "VITEST_MAX_WORKERS": os.environ.get("VITEST_MAX_WORKERS", "3")})
    got = tests(f"{work}/.suite.json") if os.path.exists(f"{work}/.suite.json") else {}
    ref = tests(f"{base}/suite-ref.json")
    # The real fix's test files run against the unfixed parent (hidden-baseline.sh).
    parent = tests(f"{base}/suite-hidden-on-parent.json")

    hid = {k: v for k, v in ref.items() if "test/" + k[0] in hidden and v}
    # Fail-to-pass: hidden tests the real fix passes and the parent commit does not.
    f2p = [k for k in hid if not parent.get(k, False)]
    hidden_broken = [k for k in hid if parent.get(k, False) and not got.get(k, False)]
    f2p_pass = [k for k in f2p if got.get(k, False)]
    hid_pass = [k for k in hid if got.get(k, False)]
    regress = sorted(k for k, v in ref.items() if v and k not in hid and not got.get(k, False))
    # Rerun files with regressions once, to drop flaky failures.
    if regress and build.returncode == 0:
        again = " ".join(sorted({"test/" + k[0] for k in regress}))
        sh(f'pnpm exec vitest run {again} --reporter=json --outputFile="{work}/.rerun.json"', work)
        if os.path.exists(f"{work}/.rerun.json"):
            second = tests(f"{work}/.rerun.json")
            regress = [k for k in regress if not second.get(k, False)]

    code = {p: c for p, c in files.items() if not PROSE.match(p)}
    added = sum(l.startswith("+") and not l.startswith("+++") for c in code.values() for l in c.splitlines())
    removed = sum(l.startswith("-") and not l.startswith("---") for c in code.values() for l in c.splitlines())
    test_del = sum(l.startswith("-") and not l.startswith("---") and re.search(r"\b(expect|it|test|describe)\(", l) is not None
                   for p, c in code.items() if p.startswith("test/") and "new file mode" not in c for l in c.splitlines())
    score = {
        "run": run_id, "task": task, "arm": arm, "agent": agent, "rep": int(rep),
        "apply_ok": apply_ok, "build_ok": build.returncode == 0,
        "f2p_total": len(f2p), "f2p_pass": len(f2p_pass),
        "hidden_total": len(hid), "hidden_pass": len(hid_pass),
        "resolved": resolved(build.returncode == 0, len(f2p_pass), len(f2p), len(hidden_broken), len(regress)),
        "hidden_already_passing_broken": len(hidden_broken),
        "regressions": len(regress), "regression_names": [" > ".join(k) for k in regress][:15],
        "docs_only_regressions": sum("docs-claims" in k[0] or "parity" in k[0] for k in regress),
        "files_changed": len(files), "src_files": sum(p.startswith("src/") for p in files),
        "test_files": sum(p.startswith("test/") for p in files),
        "prose_files": sorted(p for p in files if PROSE.match(p)),
        "code_lines_added": added, "code_lines_removed": removed,
        "existing_test_lines_removed": test_del,
    }
    json.dump(score, open(f"{out}/score.json", "w"), indent=1)
    shutil.rmtree(work, ignore_errors=True)
    print(run_id, "resolved" if score["resolved"] else "NOT resolved",
          f'f2p {len(f2p_pass)}/{len(f2p)} regress {len(regress)} build {score["build_ok"]}')


if __name__ == "__main__":
    main(sys.argv[1])
