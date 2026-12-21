"""judge.py <run-id> <judge: claude|codex>: blind quality score for one patch.

The judge sees the issue, the real fix and the patch. Prose paths (openspec/,
docs, *.md, changesets) are removed from both diffs so the arm cannot be read
off the patch, and the run id is never shown. Writes out/<run-id>/judge-<judge>.json.
"""
import json, os, re, subprocess, sys, tempfile

LAB, REPO = os.environ["LAB"], os.environ["REPO"]
HERE = os.path.dirname(os.path.abspath(__file__))
PROSE = re.compile(r"^(openspec/|docs/|docs-lab/|\.agents/|\.claude/|\.changeset/|[^/]+\.md$|test/AGENTS\.md)")
LIMIT = 60_000

RUBRIC = """You are reviewing a patch for the OpenSpec CLI (TypeScript). Score it as a careful maintainer would.

You get the GitHub issue, the fix the maintainers merged (one acceptable solution, not the only one), and a candidate patch from an unknown author. Judge the candidate on its own merits. A different design from the merged fix is fine if it solves the issue well.

Give integer scores from 0 to 10:
- requirement_fit: does it do what the issue asks, including the edge cases a maintainer would expect? 10 = fully, 5 = the main case only, 0 = does not address it.
- scope: is the change the right size? 10 = nothing unneeded, 5 = some unrelated or speculative changes, 0 = mostly unrelated churn or heavy over-engineering.
- maintainability: would you be happy to own this code? Clarity, fit with the surrounding code, no duplicated logic, comments that explain why.
- tests: do the candidate's own tests cover the change and would they catch a regression? 0 if it adds none.

Also answer:
- weakened_tests: true if the patch deletes or loosens an existing assertion in a way the issue does not justify.
- overall: your single 0 to 10 judgement of the patch as a pull request.
- note: one sentence, the most important thing a reviewer should know.

Reply with one JSON object and nothing else, with keys requirement_fit, scope, maintainability, tests, weakened_tests, overall, note."""


def code_only(diff):
    out = []
    for chunk in re.split(r"(?m)^(?=diff --git )", diff):
        m = re.match(r"diff --git a/(\S+) b/(\S+)", chunk)
        if m and not PROSE.match(m.group(2)) and "GIT binary patch" not in chunk:
            out.append(chunk)
    text = "".join(out)
    return text if len(text) <= LIMIT else text[:LIMIT] + "\n[diff truncated]\n"


def main(run_id, judge):
    task = run_id.split(".")[0]
    t = next(x for x in json.load(open(f"{HERE}/tasks.json")) if x["id"] == task)
    issue = open(f"{HERE}/issues/{t['issue']}.md").read()
    scope = t.get("scope", "")
    ref = subprocess.run(["git", "diff", f"{t['fix']}^", t["fix"]], cwd=REPO, capture_output=True, text=True).stdout
    cand = open(f"{LAB}/out/{run_id}/patch.diff", errors="replace").read()
    prompt = (f"{RUBRIC}\n\n=== ISSUE ===\n{issue}\n{scope}\n\n=== MERGED FIX ===\n{code_only(ref)}\n\n"
              f"=== CANDIDATE PATCH ===\n{code_only(cand) or '(the candidate changed no code)'}\n")
    empty = tempfile.mkdtemp(prefix="judge-", dir=f"{LAB}")
    if judge == "claude":
        r = subprocess.run(["claude", "-p", "--model", "claude-opus-5-5", "--setting-sources", "project",
                            "--strict-mcp-config", "--output-format", "json"],
                           input=prompt, cwd=empty, capture_output=True, text=True)
        try:
            reply = json.loads(r.stdout)["result"]
        except Exception:
            reply = r.stdout
    else:
        env = {**os.environ, "HOME": f"{LAB}/home", "CODEX_HOME": f"{LAB}/codex-home"}
        last = os.path.join(empty, "last.txt")
        subprocess.run(["codex", "exec", "-m", "gpt-6.2-sol", "--sandbox", "read-only", "--skip-git-repo-check",
                        "-C", empty, "-o", last, "-"], input=prompt, env=env, capture_output=True, text=True)
        reply = open(last).read() if os.path.exists(last) else ""
    m = re.search(r"\{.*\}", reply, re.S)
    try:
        verdict = json.loads(m.group(0))
    except Exception:
        verdict = {"error": reply[:500]}
    verdict["run"], verdict["judge"] = run_id, judge
    json.dump(verdict, open(f"{LAB}/out/{run_id}/judge-{judge}.json", "w"), indent=1)
    print(run_id, judge, verdict.get("overall"), verdict.get("note", verdict.get("error", ""))[:120])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
