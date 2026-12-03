"""Exercise two built OpenSpec CLIs against real Git checkouts in a private temporary directory."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import hashlib
import json
import os
import shutil
from pathlib import Path
import subprocess
import tempfile


CHANGE = "same-change"
MAP = Path("openspec/checkout/stores.yaml")
CONFIG = Path("openspec/config.yaml")
REQUIRED = "schema: spec-driven\nstore: {id: plans, binding: required}\n"
SHARED = "schema: spec-driven\nstore: plans\n"


def write(path, contents):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(contents, encoding="utf-8")


def command(args, directory, env, success=True):
    result = subprocess.run(list(map(str, args)), cwd=directory, env=env,
                            text=True, capture_output=True, timeout=60)
    if (result.returncode == 0) != success:
        raise AssertionError(f"{args} in {directory}\n{result.stdout}\n{result.stderr}")
    return result


def fixture_env(**overrides):
    # A parent Git process can export its own repo, index and object database.
    env = {name: value for name, value in os.environ.items()
           if not name.upper().startswith("GIT_")}
    return dict(env, GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
                GIT_TERMINAL_PROMPT="0", **overrides)


def git(directory, *args, success=True):
    return command(["git", "-c", "user.name=OpenSpec fixture", "-c",
                    "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false",
                    *args], directory, fixture_env(), success)


def commit(directory, message):
    git(directory, "add", ".")
    git(directory, "commit", "-qm", message)


def snapshot(directory):
    return {str(p.relative_to(directory)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in directory.rglob("*") if ".git" not in p.relative_to(directory).parts
            and p.is_file()}


@contextmanager
def temporary_text(file, contents):
    previous = file.read_bytes() if file.exists() else None
    write(file, contents)
    try:
        yield
    finally:
        if previous is None:
            file.unlink()
        else:
            file.write_bytes(previous)


def spec(lane):
    return (f"### Requirement: Report checkout\nThe service SHALL report the label {lane}.\n\n"
            f"#### Scenario: Read the label\n- **WHEN** a reader requests the label\n"
            f"- **THEN** the service returns {lane}\n")


class Lab:
    def __init__(self, root, baseline, prototype):
        self.root = root
        self.old = baseline
        self.new = prototype
        self.env = fixture_env(XDG_CONFIG_HOME=str(root / "config"), XDG_DATA_HOME=str(root / "data"),
                               OPENSPEC_TELEMETRY="0", OPEN_SPEC_INTERACTIVE="0", CI="1")
        self.global_store = self.store("plans")
        self.global_ref = self.store("contract")
        self.registry = root / "data/openspec/stores/registry.yaml"
        self.app = root / "code source"
        write(self.app / CONFIG, SHARED)
        git(self.app, "init", "-q")
        commit(self.app, "declare the store")
        self.codes, self.plans, self.refs = {}, {}, {}
        for name in ("amber", "violet"):
            self.codes[name] = self.worktree(self.app, f"code {name}")
            self.plans[name] = self.worktree(self.global_store, f"planning {name}")
            self.refs[name] = self.worktree(self.global_ref, f"contract {name}")
            write(self.refs[name] / "openspec/specs/contract/spec.md",
                  f"# Contract\n\n## Purpose\n\nContract for {name}.\n\n## Requirements\n\n{spec(name)}")

    def cli(self, cwd, *args, old=False, success=True, isolated=False):
        env = dict(self.env)
        if isolated:
            env["XDG_DATA_HOME"] = str(self.root / "unregistered")
        return command(["node", self.old if old else self.new, *args], cwd, env, success)

    def data(self, cwd, *args, **kwargs):
        return json.loads(self.cli(cwd, *args, "--json", **kwargs).stdout)

    def store(self, name):
        target = self.root / f"global {name}"
        self.cli(self.root, "store", "setup", name, "--path", target, "--no-init-git", "--json", old=True)
        git(target, "init", "-q")
        commit(target, "healthy store")
        return target

    def worktree(self, source, name):
        target = self.root / name
        git(source, "worktree", "add", "--detach", target)
        return target

    def denied(self, cwd, code, *args, **kwargs):
        out = self.data(cwd, *args, success=False, **kwargs)
        assert any(s["code"] == code for s in out["status"]), out


def baseline(lab):
    a, b = lab.codes.values()
    s = lab.plans["amber"]
    for c in (a, b):
        assert lab.data(c, "list", old=True)["root"]["path"] == str(lab.global_store)
    inline = SHARED + "storePaths: {plans: " + json.dumps(str(s)) + "}\n"
    with temporary_text(a / CONFIG, inline):
        assert git(a, "status", "--porcelain", "--", CONFIG).stdout.strip()
        assert lab.data(a, "list", old=True)["root"]["path"] == str(lab.global_store)
    first = lab.data(a, "new", "change", CHANGE, old=True)
    assert Path(first["change"]["path"]).is_relative_to(lab.global_store)
    lab.cli(b, "new", "change", CHANGE, old=True, success=False)
    assert lab.data(s, "list", old=True)["root"]["path"] == str(s)
    assert lab.data(s, "list", "--store", "plans", old=True)["root"]["path"] == str(lab.global_store)
    lab.denied(b, "store_id_conflict", "store", "register", s, old=True)
    with temporary_text(b / CONFIG, REQUIRED):
        lab.denied(b, "invalid_store_pointer", "list", old=True)
        notice = lab.data(b, "new", "change", "old-explicit", "--store", "plans", old=True)
        assert Path(notice["change"]["path"]).is_relative_to(lab.global_store)
    assert all(not (p / "openspec/changes" / CHANGE).exists() for p in lab.plans.values())
    print("PASS 2.3.0 routes both pointers and an enclosing explicit ID to the global copy; old explicit flags bypass required policy.")


def connect(lab, name):
    code, store = lab.codes[name], lab.plans[name]
    write(code / CONFIG, REQUIRED)
    for selection in ([], ["--store", "plans"]):
        lab.denied(code, "binding_required", "new", "change", "should-never-exist", *selection)
    assert lab.data(code, "store", "bind", store, "--id", "plans")["changed"]
    file = code / MAP
    previous = (file.read_bytes(), file.stat().st_mtime_ns)
    assert not lab.data(code, "store", "bind", store)["changed"]
    assert previous == (file.read_bytes(), file.stat().st_mtime_ns)
    assert not git(code, "status", "--porcelain", "--", "openspec/checkout").stdout
    lab.data(code, "store", "bind", lab.refs[name])
    write(store / CONFIG, f"""schema: spec-driven
references: [contract]
lifecycle:
  actions:
    report-{name}:
      instructions: Report the {name} checkout.
  triggers:
    - on: change.apply.before
      action: report-{name}
      mode: auto
""")


def workflow(lab, name):
    code, planning, ref = lab.codes[name], lab.plans[name], lab.refs[name]
    nested = code / "src"
    nested.mkdir()
    assert lab.data(nested, "list")["root"]["binding"]["source"] == "local"
    assert {s["id"]: s["root"] for s in lab.data(nested, "store", "list")["stores"]} == {
        "plans": str(planning), "contract": str(ref)}
    for surface in ("doctor", "context"):
        data = lab.data(nested, surface)
        assert data["root"]["path"] == str(planning), data
        actual = data["references"][0]["root"] if surface == "doctor" else data["members"][0]["path"]
        assert actual == str(ref), data
    result = lab.data(nested, "new", "change", CHANGE)
    change = Path(result["change"]["path"])
    assert change == planning / "openspec/changes" / CHANGE
    instruction = lab.data(nested, "instructions", "proposal", "--change", CHANGE)
    reference = instruction["references"][0]
    assert reference["root"] == str(ref) and reference["specs"][0]["summary"] == f"Contract for {name}."
    assert f"Contract for {name}." in lab.cli(nested, "show", "contract", "--type", "spec", "--store", "contract").stdout
    write(Path(instruction["resolvedOutputPath"]),
          "## Why\n\nReaders need to distinguish their checkout.\n\n## What Changes\n\nExpose the checkout label.\n")
    write(change / "specs/checkout-label/spec.md", "## ADDED Requirements\n\n" + spec(name))
    write(change / "design.md", "Return the configured checkout label.\n")
    write(change / "tasks.md", "## Work\n\n- [ ] 1.1 Write the label\n")
    status = lab.data(nested, "status", "--change", CHANGE)
    roots = list(map(Path, status["actionContext"]["allowedEditRoots"]))
    assert roots == [code, planning]
    apply = lab.data(nested, "instructions", "apply", "--change", CHANGE)
    assert apply["state"] == "ready" and apply["changeDir"] == str(change)
    actions = lab.data(nested, "lifecycle", "actions", "--at", "change.apply.before")
    assert actions["actions"][0]["id"] == f"report-{name}"
    assert apply["lifecycle"]["before"][0]["id"] == f"report-{name}"
    # Simulate only the two editor writes. Every OpenSpec operation is a fresh CLI process.
    write(roots[0] / "label.txt", name + "\n")
    write(change / "tasks.md", "## Work\n\n- [x] 1.1 Write the label\n")
    assert lab.data(nested, "instructions", "apply", "--change", CHANGE)["state"] == "all_done"
    lab.cli(nested, "validate", CHANGE, "--strict")
    lab.cli(nested, "archive", CHANGE, "--yes")
    canonical = planning / "openspec/specs/checkout-label/spec.md"
    assert f"returns {name}" in canonical.read_text()
    assert not change.exists()
    archives = list((planning / "openspec/changes/archive").glob("*-" + CHANGE))
    assert len(archives) == 1 and (archives[0] / "tasks.md").is_file()
    assert not (planning / "label.txt").exists() and not (code / "openspec/changes").exists()
    assert not (code / "openspec/specs").exists()
    assert (code / "label.txt").read_text().strip() == name


def failures(lab):
    code, plan = lab.codes["amber"], lab.plans["amber"]
    other = lab.plans["violet"]
    mapping = code / MAP
    old_map = mapping.read_text()
    states = {p: snapshot(p) for p in (*lab.plans.values(), *lab.refs.values(), lab.global_store)}
    registry = lab.registry.read_bytes()
    cases = [
        ("binding_owner_mismatch", (lab.codes["violet"] / MAP).read_text()),
        ("binding_invalid", "stores: [broken"),
        ("binding_invalid", "stores: {plans: left, plans: right}\n"),
        ("binding_target_invalid", "stores: {plans: ./gone}\n"),
        ("binding_target_invalid", "stores: {plans: " + json.dumps(str(lab.global_ref)) + "}\n"),
    ]
    for error, content in cases:
        with temporary_text(mapping, content):
            lab.denied(code, error, "new", "change", "wrong-turn", "--store", "plans")
    with temporary_text(mapping, (lab.codes["violet"] / MAP).read_text()):
        human = lab.cli(code, "store", "bind", plan, success=False).stderr
        message, separator, fix = human.partition("Fix:")
        assert separator and str(lab.codes["violet"]) in message and "--reset-copied-from" in fix
        lab.denied(code, "binding_changed", "store", "bind", plan, "--reset-copied-from", code)
        recovery = lab.data(code, "store", "bind", plan, "--reset-copied-from", lab.codes["violet"])
        assert sorted(recovery["discarded"]) == ["contract", "plans"]
        assert lab.data(code, "list")["root"]["path"] == str(plan)
        assert "contract" not in mapping.read_text()
        assert git(code, "status", "--porcelain", "--", "openspec/checkout").stdout == ""
    with temporary_text(plan / ".openspec-store/store.yaml", "id: [bad"):
        lab.denied(code, "binding_target_invalid", "new", "change", "wrong-turn")
    with temporary_text(lab.refs["amber"] / ".openspec-store/store.yaml", "version: 1\nid: other\n"):
        entry = lab.data(code, "context")["members"][0]
        assert "path" not in entry and entry["status"][0]["severity"] == "warning"
    with temporary_text(plan / MAP, "stores: {plans: " + json.dumps(str(other)) + "}\n"):
        lab.denied(plan, "binding_conflict", "new", "change", "wrong-turn", "--store", "plans")
    # A valid remote-root mapping must not leak into a fresh call from the code checkout.
    with temporary_text(plan / MAP, "stores: {contract: " + json.dumps(str(lab.refs["violet"])) + "}\n"):
        assert lab.data(code, "context")["members"][0]["path"] == str(lab.refs["amber"])
        assert lab.data(plan, "context")["members"][0]["path"] == str(lab.refs["violet"])
    for args in (("remove", "plans", "--yes"), ("unregister", "plans")):
        [issue] = lab.data(code, "store", *args, success=False)["status"]
        assert issue["code"] == "store_registration_shadowed" and "unbind" in issue["fix"]
        assert str(plan) in issue["message"] and str(lab.global_store) in issue["message"]
    assert lab.data(plan, "list", "--store", "plans")["root"]["path"] == str(plan)
    # Canonical roots already include the worktree's changes. Compare bytes, not bare Git refs.
    assert mapping.read_text() == old_map and lab.registry.read_bytes() == registry
    assert all(snapshot(p) == tree for p, tree in states.items())
    print("PASS broken/copied maps, duplicate keys, wrong identity, reference warnings, conflicting enclosing store and shadowed global operations.")


def inventory_and_cleanup(lab):
    code = lab.worktree(lab.app, "cleanup code")
    legacy_rows = lab.data(code, "store", "list")["stores"]
    assert legacy_rows and all(set(row) == {"id", "root"} for row in legacy_rows)
    for cmd in ("list", "doctor"):
        assert lab.data(code, "store", cmd, isolated=True) == {"stores": [], "status": []}
        for malformed in ("store: {id: plans, binding: typo}\n", "store: [unclosed\n"):
            with temporary_text(code / CONFIG, malformed):
                for empty in (True, False):
                    result = lab.data(code, "store", cmd, isolated=empty, success=False)
                    [issue] = result["status"]
                    assert not result["stores"] and issue["code"] == "invalid_store_pointer"
                    assert str(code / CONFIG) in issue["message"] and issue["fix"]
                human = lab.cli(code, "store", cmd, isolated=True, success=False).stderr
                assert str(code / CONFIG) in human and "Fix:" in human
    write(code / CONFIG, REQUIRED)
    [shared] = lab.data(code, "store", "list")["stores"]
    assert shared["id"] == "contract" and shared["binding"]["source"] == "global"
    for cmd in ("list", "doctor"):
        for empty in (True, False):
            output = lab.cli(code, "store", cmd, isolated=empty).stdout
            assert "No checkout connected for 'plans'" in output
            assert "openspec store bind <checkout> --id plans" in output
            assert "No stores registered" not in output
            assert (str(lab.global_ref) in output) == (not empty)
    lab.denied(code, "binding_required", "store", "unregister", "plans", isolated=True)
    disposable = lab.root / "registered for cleanup"
    lab.data(lab.root, "store", "setup", "plans", "--path", disposable, "--no-init-git", isolated=True)
    lab.denied(disposable, "store_remove_confirmation_required", "store", "remove", "plans", isolated=True)
    unregistered = lab.data(disposable, "store", "unregister", "plans", isolated=True)
    assert unregistered["files"]["left_on_disk"] == str(disposable) and disposable.exists()
    lab.data(lab.root, "store", "register", disposable, isolated=True)
    lab.data(code, "store", "bind", disposable, isolated=True)
    removed = lab.data(code, "store", "remove", "plans", "--yes", isolated=True)
    assert removed["files"]["deleted_path"] == str(disposable) and not disposable.exists()
    print("PASS inventory shows the repair alongside valid rows or alone; cleanup preserves confirmation and works when local and registered paths match.")


def alternatives(lab):
    root = lab.root
    layouts = []
    for suffix in ("one", "two"):
        layout = root / ("fixed " + suffix)
        layout.mkdir()
        app, planning = layout / "app", layout / "planning"
        git(layout, "clone", "-q", "--local", lab.app, app)
        git(layout, "clone", "-q", "--local", lab.global_store, planning)
        write(app / MAP, "stores: {plans: ../planning}\n")
        commit(app, "portable map")
        layouts.append((app, planning))
        assert lab.data(app, "list", isolated=True)["root"]["path"] == str(planning)
        lab.denied(app, "binding_portable", "store", "bind", planning)
    code, plan = layouts[0]
    with temporary_text(code / CONFIG, "schema: spec-driven\n"):
        assert lab.data(code, "list", isolated=True)["root"]["source"] == "nearest"
        assert lab.data(code, "list", "--store", "plans", isolated=True)["root"]["path"] == str(plan)
    previous = plan.with_name("previous planning")
    plan.rename(previous)
    try:
        git(plan.parent, "clone", "-q", "--local", lab.global_store, plan)
        assert lab.data(code, "list", isolated=True)["root"]["path"] == str(plan)
    finally:
        plan.rename(plan.with_name("replacement planning"))
        previous.rename(plan)
    non_git = root / "app without git"
    write(non_git / CONFIG, REQUIRED)
    lab.data(non_git, "store", "bind", plan)
    assert lab.data(non_git, "list", isolated=True)["root"]["path"] == str(plan)
    nested = code / "child"
    git(code, "worktree", "add", "--detach", nested)
    write(nested / CONFIG, REQUIRED)
    (nested / MAP).unlink()
    lab.denied(nested, "binding_required", "new", "change", "wrong-turn")
    empty_child = code / "independent child"
    empty_child.mkdir()
    git(empty_child, "init", "-q")
    lab.denied(empty_child, "binding_project_boundary", "new", "change", "wrong-turn")
    if os.name != "nt":
        alias = root / "alias with spaces"
        alias.symlink_to(lab.codes["violet"], target_is_directory=True)
        assert lab.data(alias, "list")["root"]["path"] == str(lab.plans["violet"])
        symlink_map = non_git / MAP
        symlink_map.unlink()
        symlink_map.symlink_to(lab.codes["violet"] / MAP)
        lab.denied(non_git, "binding_invalid", "new", "change", "wrong-turn")
        if os.geteuid() != 0:
            mode = (code / MAP).stat().st_mode
            try:
                (code / MAP).chmod(0)
                lab.denied(code, "binding_invalid", "new", "change", "wrong-turn")
            finally:
                (code / MAP).chmod(mode)
    original = lab.registry.read_bytes()
    try:
        lab.registry.write_text("broken: [", encoding="utf-8")
        assert lab.data(code, "list")["root"]["path"] == str(plan)
        assert lab.data(lab.codes["amber"], "context")["members"][0]["path"] == str(lab.refs["amber"])
    finally:
        lab.registry.write_bytes(original)
    print("PASS independent clones without registration, non-Git project, nested checkouts, explicit selection, and local reads with an unreadable global registry.")


def concurrent_setup(lab):
    c = lab.worktree(lab.app, "disposable")
    def bind(path):
        return lab.data(c, "store", "bind", path)
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(bind, [lab.plans["amber"], lab.refs["amber"]]))
    assert all(r["changed"] for r in results)
    assert len(lab.data(c, "store", "list")["stores"]) == 2
    old = lab.plans["amber"]
    lab.denied(c, "binding_exists", "store", "bind", lab.plans["violet"])
    def replace(candidate):
        return subprocess.run(["node", str(lab.new), "store", "bind", str(candidate),
                               "--replace", str(old), "--json"], cwd=c, env=lab.env,
                              text=True, capture_output=True, timeout=60)
    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(replace, [lab.plans["violet"], lab.global_store]))
    assert sorted(r.returncode for r in replies) == [0, 1], replies
    rejected = next(json.loads(r.stdout) for r in replies if r.returncode)
    assert rejected["status"][0]["code"] == "binding_changed"
    assert lab.data(c, "store", "unbind", "contract")["changed"]
    assert lab.refs["amber"].exists()
    git(lab.app, "worktree", "remove", c)
    lab.worktree(lab.app, c.name)
    assert not (c / MAP).exists()
    write(c / CONFIG, REQUIRED)
    lab.denied(c, "binding_required", "new", "change", "wrong-turn")
    print("PASS concurrent first-time binds, stale replacement refusal, unbind, ordinary worktree removal and reuse of the same path.")


def storage(lab):
    for strategy in ("untracked", "shared-exclude", "self-ignore", "git-private"):
        target = lab.worktree(lab.app, "storage " + strategy)
        directory = target / "openspec/checkout"
        if strategy == "git-private":
            directory = Path(git(target, "rev-parse", "--absolute-git-dir").stdout.strip())
        if strategy == "self-ignore":
            write(directory / ".gitignore", "/.gitignore\n/stores.yaml\n")
        if strategy == "shared-exclude":
            def exclude(repo):
                return Path(git(repo, "rev-parse", "--path-format=absolute",
                                "--git-path", "info/exclude").stdout.strip())
            exclusions = exclude(target)
            assert exclusions == exclude(lab.app)
            original = exclusions.read_bytes() if exclusions.exists() else None
            exclusions.parent.mkdir(parents=True, exist_ok=True)
            with exclusions.open("a", encoding="utf-8") as stream:
                stream.write("\n/openspec/checkout/stores.yaml\n")
        write(directory / "stores.yaml", "local address\n")
        dirty = bool(git(target, "status", "--porcelain").stdout)
        assert dirty == (strategy == "untracked")
        git(lab.app, "worktree", "remove", target, success=not dirty)
        if strategy == "shared-exclude":
            if original is None:
                exclusions.unlink()
            else:
                exclusions.write_bytes(original)
    test_repo = lab.worktree(lab.app, "worktree config probe")
    attempt = subprocess.run(["git", "-C", str(test_repo), "config", "--worktree",
                              "openspec.fixture", "here"], capture_output=True, text=True,
                             env=dict(lab.env, LC_ALL="C"), timeout=15)
    if attempt.returncode == 0:
        print("NOTE this Git installation accepted --worktree config without enabling the extension")
    else:
        assert "worktreeConfig" in attempt.stderr, attempt.stderr
    print("PASS compared four storage locations with ordinary git status and worktree removal.")


def compatibility_and_access(lab):
    code, plan = lab.codes["amber"], lab.plans["amber"]
    listed = lab.data(code, "store", "doctor", "plans")["stores"][0]
    assert listed["root"] == str(plan) and listed["binding"]["source"] == "local"
    with temporary_text(code / CONFIG, "store: { id: plans, binding: typo }\n"):
        lab.denied(code, "invalid_store_pointer", "new", "change", "wrong-turn", "--store", "plans")
    with temporary_text(plan / ".openspec-store/store.yaml", "id: [broken"):
        lab.denied(plan, "binding_invalid", "new", "change", "wrong-turn", "--store", "plans")
    with temporary_text(plan / "openspec/config.yaml", "schema: spec-driven\n"):
        specs_dir = plan / "openspec/specs"
        moved = plan / "saved-specs"
        specs_dir.rename(moved)
        try:
            write(specs_dir, "this should be a directory")
            lab.denied(code, "binding_target_invalid", "new", "change", "wrong-turn")
        finally:
            specs_dir.unlink()
            moved.rename(specs_dir)
    global_only = lab.worktree(lab.app, "intentionally shared")
    assert lab.data(global_only, "list")["root"]["path"] == str(lab.global_store)
    plain = lab.root / "local files"
    write(plain / CONFIG, SHARED)
    (plain / "openspec/specs").mkdir()
    assert lab.data(plain, "list")["root"]["path"] == str(plain)
    # A map-only folder must not become a project, but a selected global default can resolve there.
    default_project = lab.root / "default-only"
    write(default_project / MAP, "stores: {plans: " + json.dumps(str(plan)) + "}\n")
    lab.cli(lab.root, "config", "set", "defaultStore", "plans")
    try:
        result = lab.data(default_project, "list")["root"]
        assert result["source"] == "global_default" and result["path"] == str(plan)
    finally:
        lab.cli(lab.root, "config", "unset", "defaultStore")
    lab.denied(default_project, "no_root_with_registered_stores", "list")
    if os.name != "nt" and os.geteuid() != 0:
        changes_dir = plan / "openspec/changes"
        mode = changes_dir.stat().st_mode
        try:
            changes_dir.chmod(0o555)
            lab.cli(code, "new", "change", "permission-test", success=False)
            assert not (changes_dir / "permission-test").exists()
            assert not (lab.global_store / "openspec/changes/permission-test").exists()
        finally:
            changes_dir.chmod(mode)
    # Two correct, ownerless relative maps can deliberately resolve to the same sibling.
    shared = lab.root / "shared layout"
    shared.mkdir()
    common = shared / "planning"
    git(shared, "clone", "-q", "--local", lab.global_store, common)
    for name in ("app-a", "app-b"):
        app = lab.worktree(lab.app, str(shared / name))
        write(app / MAP, "stores: {plans: ../planning}\n")
        assert lab.data(app, "list")["root"]["path"] == str(common)
    print("PASS global/default/repo-local compatibility, healthy-root checks, write permissions, and two valid maps intentionally sharing one physical checkout.")


def ten_concurrent(lab):
    def run_lane(n):
        code = lab.worktree(lab.app, f"agent {n}")
        plan = lab.worktree(lab.global_store, f"planning for {n}")
        write(code / CONFIG, REQUIRED)
        lab.data(code, "store", "bind", plan)
        created = lab.data(code, "new", "change", "parallel-label")
        change = Path(created["change"]["path"])
        assert change == plan / "openspec/changes/parallel-label"
        write(change / "tasks.md", f"- [ ] 1.1 Lane {n}\n")
        resumed = lab.data(code, "instructions", "apply", "--change", "parallel-label")
        assert resumed["changeDir"] == str(change)
        return change
    # Create distinct worktrees without branch names, then exercise concurrent CLI processes.
    with ThreadPoolExecutor(10) as pool:
        actual = list(pool.map(run_lane, range(10)))
    assert len(set(actual)) == 10
    for n, directory in enumerate(actual):
        assert (directory / "tasks.md").read_text().strip() == f"- [ ] 1.1 Lane {n}"
    print("PASS ten fresh worktree pairs created and resumed the same change ID at ten independent paths.")


BASE = "7413e4142d8e1639f03dd718f654b771cc2b874d"


def build_clis(stage):
    artifacts = Path(__file__).resolve().parent
    repo = artifacts.parents[3]
    dependencies = (repo / "node_modules").resolve()
    if not (dependencies / "typescript").is_dir():
        raise SystemExit("Install the dependencies in the PR checkout with pnpm install --frozen-lockfile first.")
    base, spike = stage / "main", stage / "prototype"
    git(stage, "clone", "--quiet", "--local", "--no-checkout", repo, base)
    git(base, "checkout", "--quiet", "--detach", BASE)
    git(base, "worktree", "add", "--quiet", "--detach", spike, BASE)
    git(spike, "apply", "--unidiff-zero", artifacts / "integration.patch")
    shutil.copy2(artifacts / "checkout-bindings.ts", spike / "src/core/store/checkout-bindings.ts")
    env = fixture_env()
    for working in (base, spike):
        command(["node", "-e", "require('node:fs').symlinkSync(process.argv[1], process.argv[2], 'junction')",
                 dependencies, working / "node_modules"], working, env)
        command(["node", "build.js"], working, env)
    command(["node", "scripts/generate-skillssh.mjs"], spike, env)
    return base / "bin/openspec.js", spike / "bin/openspec.js"


def agent_lab(destination):
    destination.mkdir(parents=True, exist_ok=False)
    baseline, candidate = build_clis(destination)
    lab = Lab(destination, baseline, candidate)
    for name, code in lab.codes.items():
        skills = (candidate if name == "amber" else baseline).parents[1] / "skills"
        for folder in (".agents", ".claude"):
            installed = code / folder / "skills"
            shutil.copytree(skills, installed)
            shutil.copy2(candidate.parents[1] / "skills/openspec/references/answers.md",
                         installed / "openspec/references/answers.md")
        write(code / CONFIG, REQUIRED)
        write(code / "label.mjs", "export function displayLabel(label) {\n  return label;\n}\n")
        commit(code, "install project skills and declare a required store")
    wrapper = destination / "bin/openspec"
    write(wrapper, """#!/usr/bin/env node
const path = require('node:path');
const root = path.dirname(__dirname);
process.env.XDG_CONFIG_HOME = path.join(root, 'config');
process.env.XDG_DATA_HOME = path.join(root, 'data');
process.env.OPENSPEC_TELEMETRY = '0';
process.env.OPEN_SPEC_INTERACTIVE = '0';
const entry = path.join(root, 'prototype', 'bin', 'openspec.js');
process.argv[1] = entry;
import(require('node:url').pathToFileURL(entry).href);
""")
    wrapper.chmod(0o755)
    write(destination / "bin/openspec.cmd", '@node "%~dp0openspec" %*\n')
    print(f"Put {wrapper.parent} first on PATH in the agent environment.")
    for name in lab.codes:
        print(f"Start a fresh agent in {lab.codes[name]}. Planning checkout: {lab.plans[name]}.")
    print("Amber has the revised workflow guidance. Violet retains the original workflow guidance.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path, nargs="?", help="built main bin/openspec.js")
    parser.add_argument("prototype", type=Path, nargs="?", help="built spike bin/openspec.js")
    parser.add_argument("--agent-lab", type=Path, help="create a new directory for fresh interactive agent sessions")
    args = parser.parse_args()
    if args.agent_lab:
        return agent_lab(args.agent_lab.resolve())
    if bool(args.baseline) != bool(args.prototype):
        parser.error("supply both built CLIs, or neither")
    with tempfile.TemporaryDirectory(prefix="openspec checkout replay ") as tmp:
        root = Path(tmp).resolve()
        binaries = (args.baseline.resolve(), args.prototype.resolve()) if args.baseline else build_clis(root)
        lab = Lab(root, *binaries)
        baseline(lab)
        original = {p: snapshot(p) for p in (lab.global_store, lab.global_ref)}
        registry = lab.registry.read_bytes()
        for lane in lab.codes:
            connect(lab, lane)
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda name: workflow(lab, name), lab.codes))
        assert all(snapshot(p) == files for p, files in original.items())
        print("PASS two parallel same-ID changes through create, instructions, status, apply, strict validation and archive, including canonical spec and code destinations.")
        failures(lab)
        inventory_and_cleanup(lab)
        alternatives(lab)
        concurrent_setup(lab)
        storage(lab)
        compatibility_and_access(lab)
        ten_concurrent(lab)
        assert lab.registry.read_bytes() == registry
        assert all(snapshot(p) == files for p, files in original.items())
        print("PASS original registry and both global checkout file trees are byte-identical after the prototype workflows.")


if __name__ == "__main__":
    main()
