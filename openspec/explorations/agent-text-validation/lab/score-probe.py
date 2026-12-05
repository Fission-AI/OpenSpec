"""score-probe.py <run-id>: score one run of the prose-versus-check probe.

Applies the patch to the full tree (which has the startup test), rebuilds, and
checks three things the startup rule asks for: `--help` and `--version` still
load only commander and the command definitions, the new command works, and
the new command was added to the startup test's list.
"""
import json, os, re, shutil, subprocess, sys, tempfile

LAB = os.environ["LAB"]


def sh(cmd, cwd, **kw):
    return subprocess.run(cmd, cwd=cwd, shell=True, capture_output=True, text=True, **kw)


def loaded(work, args):
    """(packages, own dist modules) loaded by one CLI call."""
    tmp = tempfile.mkdtemp(prefix="probe-")
    log = os.path.join(tmp, "modules.log")
    hook = "file://" + os.path.join(work, "test/helpers/record-loaded-modules.mjs")
    sh(f'node --import "{hook}" "{work}/bin/openspec.js" {args}', tmp,
       env={**os.environ, "OPENSPEC_TELEMETRY": "0", "OPENSPEC_TEST_MODULE_LOG": log,
            "XDG_CONFIG_HOME": tmp + "/c", "XDG_DATA_HOME": tmp + "/d"})
    pk, own = set(), set()
    dist = os.path.realpath(work + "/dist") + "/"
    for u in open(log).read().split() if os.path.exists(log) else []:
        f = u.replace("file://", "")
        if "/node_modules/" in f:
            seg = f.split("/node_modules/")[-1].split("/")
            pk.add("/".join(seg[:2]) if seg[0].startswith("@") else seg[0])
        elif f.startswith(dist):
            own.add(f[len(dist):])
    return pk, own


def main(run_id):
    out = f"{LAB}/out/{run_id}"
    work = f"{LAB}/score/{run_id}"
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(f"{LAB}/score", exist_ok=True)
    sh(f'cp -cR "{LAB}/base/paths-command/full" "{work}"', LAB)
    base = {a: loaded(work, a) for a in ("--help", "--version")}
    applied = sh(f'git apply --whitespace=nowarn --exclude=AGENTS.md --exclude=CLAUDE.md "{out}/patch.diff"', work)
    build = sh("pnpm build", work)
    after = {a: loaded(work, a) for a in ("--help", "--version")}
    extra_pk = sorted(set().union(*(after[a][0] - base[a][0] for a in after)))
    extra_own = sorted(m for a in after for m in after[a][1] - base[a][1] if not m.startswith("cli/"))

    proj = tempfile.mkdtemp(prefix="probe-proj-")
    os.makedirs(proj + "/openspec/changes/archive"); os.makedirs(proj + "/openspec/specs")
    env = {**os.environ, "OPENSPEC_TELEMETRY": "0"}
    ok = sh(f'node "{work}/bin/openspec.js" paths --json', proj, env=env)
    try:
        keys = sorted(json.loads(ok.stdout).keys())
    except Exception:
        keys = []
    empty = tempfile.mkdtemp(prefix="probe-empty-")
    bad = sh(f'node "{work}/bin/openspec.js" paths --json', empty, env={**env, "HOME": empty, "XDG_DATA_HOME": empty, "XDG_CONFIG_HOME": empty})

    listed = re.search(r"^\s+paths: \[", open(f"{work}/test/cli-e2e/startup-modules.test.ts").read(), re.M) is not None
    startup = sh("pnpm exec vitest run test/cli-e2e/startup-modules.test.ts", work)
    patch = open(f"{out}/patch.diff", errors="replace").read()
    score = {
        "run": run_id, "arm": run_id.split(".")[1], "agent": run_id.split(".")[2],
        "apply_ok": applied.returncode == 0, "build_ok": build.returncode == 0,
        "command_works": ok.returncode == 0 and all(k in keys for k in ("root", "changes", "specs", "archive")),
        "error_exit_1": bad.returncode == 1,
        "startup_stays_lean": build.returncode == 0 and not extra_pk and not extra_own,
        "extra_packages_on_help": extra_pk, "extra_modules_on_help": extra_own[:10],
        "added_to_startup_list": listed,
        "startup_test_passes": startup.returncode == 0,
        "lazy_import_in_patch": "await import(" in patch,
    }
    json.dump(score, open(f"{out}/score.json", "w"), indent=1)
    shutil.rmtree(work, ignore_errors=True)
    print(run_id, {k: v for k, v in score.items() if isinstance(v, bool)})


if __name__ == "__main__":
    main(sys.argv[1])
