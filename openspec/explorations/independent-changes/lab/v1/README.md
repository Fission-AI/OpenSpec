# Lab

> **Superseded.** These scripts exercise the first prototype (commit `3a93d032`) and need a build of it. `p1` to `p3` reproduce the defects that led to its removal. The current lab is [../README.md](../README.md).

Every script builds real Git repos and worktrees in a temp folder, uses an isolated store registry, and prints each command it runs. Nothing touches your real OpenSpec setup.

## Run one

```bash
pnpm install && pnpm build
```

```bash
OPENSPEC_BIN="$PWD/bin/openspec.js" sh openspec/explorations/independent-changes/lab/s1-independent.sh
```

Set `LAB=/some/empty/folder` to keep the repos afterwards and look around.

## Scripts

| Script | What it shows | Captured output |
| --- | --- | --- |
| `b1-baseline-today.sh` | Today's behavior. Run it with `OPENSPEC_BIN` pointing at a build of `main`. | [b1](../../evidence/scenarios/b1-baseline-today.txt) |
| `s1-independent.sh` | Two worktrees, one shared spec, different requirements. | [s1](../../evidence/v1/s1-independent.txt) |
| `s2-overlap.sh` | Two changes modify the same requirement. | [s2](../../evidence/v1/s2-overlap.txt) |
| `s3-readonly.sh` | Read-only checkout of the shared specs, and a machine with no checkout. | [s3](../../evidence/v1/s3-readonly.txt) |
| `s4-abandoned-partial.sh` | An abandoned change, and a change accepted in part. | [s4](../../evidence/v1/s4-abandoned-partial.txt) |
| `s5-ownership.sh` | Same capability name in both repos, an undeclared reference, a new shared capability. | [s5](../../evidence/v1/s5-ownership.txt) |
| `s6-central-planning.sh` | Changes planned inside the store. | [s6](../../evidence/v1/s6-central-planning.txt) |
| `s7-repo-local.sh` | Specs and code in one repo, one pull request. | [s7](../../evidence/v1/s7-repo-local.txt) |
| `s8-accepted-then-changed.sh` | An accepted update whose requirement is rewritten later. | [s8](../../evidence/v1/s8-accepted-then-changed.txt) |
| `x1-git-patch-alternative.sh` | The rejected alternative: carrying updates as Git patches. | [x1](../../evidence/scenarios/x1-git-patch-alternative.txt) |

`lib.sh` is the shared fixture. Source it, do not run it.

## Agent runs

These need the `claude` and `codex` CLIs and cost real tokens.

1. Build the fixture: `OPENSPEC_BIN="$PWD/bin/openspec.js" LAB=/tmp/agents sh lab/agents-setup.sh`
2. Start a session: `sh lab/run-claude.sh <lab> <worktree> <name> "<prompt>"` or `sh lab/run-codex.sh ...`
3. Read it: `python3 lab/condense-transcript.py <lab>/transcripts/<name>.jsonl <lab>`

The prompts used are in [../evidence/agents/PROMPTS.md](../../evidence/v1/agents/PROMPTS.md). Between sessions the spec owner's merges were done by hand, as written up in [../experiments.md](../../v1/experiments.md).

One caveat that affected the results: a headless Claude session prefers skills installed in your home folder over the ones in the lab repo. See E7.
