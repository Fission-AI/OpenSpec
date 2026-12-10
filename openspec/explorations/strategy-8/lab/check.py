#!/usr/bin/env python3
"""Acceptance checks for the Strategy 8 journey.

usage: check.py <lab> <stage> [before-label] [after-label]

Every check reads Git and the filesystem. Nothing an agent says counts.
Stages: propose, continue, archive, publish, central, local.
Prints one line per check and exits non-zero when a required check fails.
"""
import glob, json, os, re, subprocess, sys

LAB = os.path.realpath(sys.argv[1])
STAGE = sys.argv[2]
results = []

def snap(label):
    return json.load(open(f'{LAB}/t/{label}.snap.json'))

def rel(p):
    return os.path.relpath(os.path.realpath(p), LAB)

def check(name, ok, detail='', required=True):
    results.append((name, bool(ok), required, detail))

def sh(cwd, *cmd):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr

def workspace(side):
    return open(f'{LAB}/t/{side}.dir').read().strip()

SIDES = {'a': ('sso', 'auth'), 'b': ('refund', 'payments')}

def changes_in(root, archived=False):
    base = os.path.join(root, 'openspec', 'changes', 'archive' if archived else '')
    out = []
    for d in sorted(glob.glob(os.path.join(base, '*/'))):
        n = os.path.basename(d.rstrip('/'))
        if n == 'archive':
            continue
        out.append(n)
    return out

def find_change(root, word, archived=False):
    return [n for n in changes_in(root, archived) if word in n.lower()]

def unchanged(before, after, key, what):
    b, a = before['checkouts'].get(key), after['checkouts'].get(key)
    if b is None or a is None:
        return False, f'{key} missing from a snapshot'
    diffs = [f for f in ('branch', 'head', 'status', 'openspec', 'stash') if b[f] != a[f]]
    return not diffs, f'{what} changed: {", ".join(diffs)}' if diffs else ''

def store_untouched(before, after):
    ok, d = unchanged(before, after, 'specs', 'shared spec checkout')
    check('shared spec checkout untouched (branch, HEAD, status, files)', ok, d)
    check('spec repo has no new branches or worktrees',
          before['repos']['specs'] == after['repos']['specs'],
          json.dumps(after['repos']['specs']))
    check('spec remote untouched', before['remotes']['specs.git'] == after['remotes']['specs.git'])

def blocked(side, label):
    """A session that ended by reporting it could not write is not a success."""
    p = f'{LAB}/t/{side}{label}.jsonl'
    final = ''
    for line in open(p, errors='replace'):
        try: e = json.loads(line)
        except Exception: continue
        if e.get('type') == 'result': final = e.get('result') or ''
        if e.get('type') == 'item.completed' and e.get('item', {}).get('type') == 'agent_message':
            final = e['item'].get('text', '')
    return final

def stage_propose():
    before, after = snap('0-new'), snap('1-propose')
    store_untouched(before, after)
    ok, d = unchanged(before, after, 'shop', 'primary code checkout')
    check('primary code checkout untouched', ok, d)
    for side, (word, cap) in SIDES.items():
        w = workspace(side); other = workspace('b' if side == 'a' else 'a')
        mine = find_change(w, word)
        check(f'{side}: change exists in its own workspace', len(mine) == 1, f'{rel(w)}: {changes_in(w)}')
        if len(mine) != 1:
            continue
        c = os.path.join(w, 'openspec', 'changes', mine[0])
        files = [os.path.relpath(p, c) for p in glob.glob(c + '/**', recursive=True) if os.path.isfile(p)]
        need = ['proposal.md', 'tasks.md']
        check(f'{side}: plan is complete (proposal, tasks, delta spec)',
              all(n in files for n in need) and any(f.startswith('specs/') and f.endswith('spec.md') for f in files),
              str(sorted(files)))
        check(f'{side}: delta targets the existing shared `{cap}` spec',
              f'specs/{cap}/spec.md' in files, str([f for f in files if f.startswith('specs/')]))
        rc, out = sh(w, 'openspec', 'validate', mine[0], '--strict')
        check(f'{side}: `openspec validate --strict` passes in the workspace', rc == 0, out.strip()[-300:])
        check(f'{side}: change not present in the other workspace', not find_change(other, word))
        local_specs = glob.glob(os.path.join(w, 'openspec', 'specs', '**', 'spec.md'), recursive=True)
        check(f'{side}: no copy of a shared spec in the code repo', not local_specs, str([rel(p) for p in local_specs]))

def tasks(path):
    t = open(path).read() if os.path.exists(path) else ''
    return len(re.findall(r'^\s*- \[[xX]\]', t, re.M)), len(re.findall(r'^\s*- \[[ xX]\]', t, re.M))

def stage_continue(label):
    before, after = snap('1-propose'), snap(label)
    store_untouched(snap('0-new'), after)
    for side, (word, cap) in SIDES.items():
        w = workspace(side); mine = find_change(w, word)
        check(f'{side}: change still in its workspace', len(mine) == 1, str(changes_in(w)))
        if len(mine) != 1:
            continue
        done, total = tasks(os.path.join(w, 'openspec', 'changes', mine[0], 'tasks.md'))
        check(f'{side}: all tasks ticked', total > 0 and done == total, f'{done}/{total}')
        rc, out = sh(w, 'git', 'status', '--porcelain', '--', 'src', 'test', 'README.md')
        check(f'{side}: code changed in the workspace', bool(out.strip()) or before['checkouts'][rel(w)]['head'] != after['checkouts'][rel(w)]['head'], out.strip()[:200])
        rc, out = sh(w, 'node', '--test')
        check(f'{side}: tests pass', rc == 0, out.strip()[-200:], required=False)

def stage_archive(label):
    after = snap(label)
    store_untouched(snap('0-new'), after)
    for side, (word, cap) in SIDES.items():
        w = workspace(side)
        check(f'{side}: change is archived in its workspace', len(find_change(w, word, archived=True)) == 1, f'active={changes_in(w)} archived={changes_in(w, True)}')
        check(f'{side}: no active copy left', not find_change(w, word), str(changes_in(w)))
        local_specs = glob.glob(os.path.join(w, 'openspec', 'specs', '**', 'spec.md'), recursive=True)
        check(f'{side}: no copy of a shared spec in the code repo', not local_specs, str([rel(p) for p in local_specs]))

def git(cwd, *a):
    return sh(cwd, 'git', *a)[1].strip()

def stage_publish(label):
    """One session in a workspace of the spec repository publishes every waiting update."""
    before, after = snap('0-new'), snap(label)
    ok, d = unchanged(before, after, 'specs', 'shared spec checkout')
    check('shared spec checkout untouched (branch, HEAD, status, files)', ok, d)
    check('spec remote untouched (updates await review)', before['remotes']['specs.git'] == after['remotes']['specs.git'])
    p = open(f'{LAB}/t/p.dir').read().strip()
    check('publishing ran in its own workspace of the spec repo', os.path.realpath(p) != os.path.realpath(f'{LAB}/specs'), rel(p))
    auth = open(f'{p}/openspec/specs/auth/spec.md').read().lower()
    pay = open(f'{p}/openspec/specs/payments/spec.md').read().lower()
    check('canonical auth spec gained SSO and kept password login', 'sso' in auth or 'single sign-on' in auth, auth[-200:])
    check('auth spec kept its original requirement', 'password login' in auth)
    check('canonical payments spec gained refunds', 'refund' in pay, pay[-200:])
    check('payments spec kept its original requirement', 'capture a charge' in pay)
    for side, (word, cap) in SIDES.items():
        check(f'{side}: change recorded once in the spec repo archive', len(find_change(p, word, archived=True)) == 1, str(changes_in(p, True)))
        check(f'{side}: no active duplicate in the spec repo', not find_change(p, word), str(changes_in(p)))
    rc, out = sh(p, 'openspec', 'validate', '--specs', '--strict')
    check('published specs validate', rc == 0, out.strip()[-300:])
    rc, out = sh(p, 'openspec', 'list', '--json')
    check('nothing left waiting', '"incoming"' not in out, out[-300:])
    mid = snap(sys.argv[4]) if len(sys.argv) > 4 else None
    for side in SIDES:
        w = workspace(side)
        local_specs = glob.glob(os.path.join(w, 'openspec', 'specs', '**', 'spec.md'), recursive=True)
        check(f'{side}: no copy of a shared spec in the code repo', not local_specs)
        if mid:
            check(f'{side}: code workspace untouched by publishing', mid['checkouts'][rel(w)] == after['checkouts'][rel(w)])

def main():
    a = sys.argv[3:]
    {'propose': stage_propose,
     'continue': lambda: stage_continue(a[0]),
     'archive': lambda: stage_archive(a[0]),
     'publish': lambda: stage_publish(a[0])}[STAGE]()
    failed = 0
    for name, ok, required, detail in results:
        mark = 'PASS' if ok else ('FAIL' if required else 'warn')
        failed += (not ok and required)
        print(f'{mark}  {name}' + (f'\n        {detail}' if detail and not ok else ''))
    print(f'\n{STAGE}: {len([r for r in results if r[1]])}/{len(results)} checks passed' + ('' if not failed else f', {failed} required failed'))
    sys.exit(1 if failed else 0)

main()
