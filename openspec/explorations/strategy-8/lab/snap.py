#!/usr/bin/env python3
"""Record the Git and file state of every checkout in a lab.

usage: snap.py <lab> <label>   ->  <lab>/t/<label>.snap.json

Measured, not reported by an agent: branch, HEAD, working-tree status, every
file under openspec/ with a content hash, branches, worktrees and the refs of
each bare remote.
"""
import hashlib, json, os, subprocess, sys

def git(cwd, *args):
    r = subprocess.run(['git', '-C', cwd, *args], capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else None

def tree(root):
    out = {}
    base = os.path.join(root, 'openspec')
    for dp, dn, fn in os.walk(base):
        for f in fn:
            p = os.path.join(dp, f)
            try:
                out[os.path.relpath(p, root)] = hashlib.sha1(open(p, 'rb').read()).hexdigest()[:12]
            except OSError:
                pass
    return out

def checkout(path):
    status = git(path, 'status', '--porcelain=v1', '--untracked-files=all') or ''
    lines = [l for l in status.splitlines()
             if not l[3:].startswith(('.claude/', '.agents/', '.codex/'))]
    return {
        'branch': git(path, 'branch', '--show-current') or None,
        'head': git(path, 'rev-parse', 'HEAD'),
        'status': lines,
        'openspec': tree(path),
        'stash': len((git(path, 'stash', 'list') or '').splitlines()),
    }

def main():
    lab, label = sys.argv[1], sys.argv[2]
    lab = os.path.realpath(lab)
    snap = {'checkouts': {}, 'repos': {}, 'remotes': {}}
    seen = set()
    for name in sorted(os.listdir(lab)):
        p = os.path.join(lab, name)
        if name.endswith('.git') and os.path.isdir(p):
            refs = git(p, 'for-each-ref', '--format=%(refname) %(objectname)') or ''
            snap['remotes'][name] = dict(l.split(' ') for l in refs.splitlines())
            continue
        if not os.path.exists(os.path.join(p, '.git')) or name in ('t', 'zdot'):
            continue
        wl = git(p, 'worktree', 'list', '--porcelain') or ''
        worktrees = [os.path.realpath(l[9:]) for l in wl.splitlines() if l.startswith('worktree ')]
        refs = git(p, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads') or ''
        snap['repos'][name] = {
            'worktrees': [os.path.relpath(w, lab) for w in worktrees],
            'branches': dict(l.split(' ') for l in refs.splitlines()),
        }
        for w in worktrees:
            if w in seen or not os.path.isdir(w):
                continue
            seen.add(w)
            snap['checkouts'][os.path.relpath(w, lab)] = checkout(w)
    out = os.path.join(lab, 't', f'{label}.snap.json')
    json.dump(snap, open(out, 'w'), indent=1, sort_keys=True)
    print(out)

if __name__ == '__main__':
    main()
