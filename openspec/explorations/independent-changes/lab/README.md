# Lab

Every script builds real Git repos and worktrees in a temp folder, uses an isolated store registry, and prints each command it runs. Nothing touches your real OpenSpec setup.

## Run one

```bash
pnpm install && pnpm build
```

```bash
OPENSPEC_BIN="$PWD/bin/openspec.js" sh openspec/explorations/independent-changes/lab/s1-three-changes.sh
```

Set `LAB=/some/empty/folder` to keep the repos afterwards and look around.

## Scripts

| Script | What it shows | Captured output |
| --- | --- | --- |
| `s1-three-changes.sh` | Three changes to one shared spec from three worktrees: independent, non-overlapping, overlapping, a conflict of meaning, owner-side adoption from a remote branch, and history. | [s1](../evidence/scenarios/s1-three-changes.txt) |
| `s2-timing.sh` | The spec moves while a change is planned, an update is prepared but not merged, and work is archived before the owner has looked. | [s2](../evidence/scenarios/s2-timing.txt) |
| `s3-environments.sh` | Read-only, shallow and missing checkouts of the shared spec repo. | [s3](../evidence/scenarios/s3-environments.txt) |
| `s4-monorepo.sh` | Two `openspec/` folders in one repository, linked by a `path` reference. No store. | [s4](../evidence/scenarios/s4-monorepo.txt) |
| `s5-repo-local.sh` | Specs and code in one repo. Run on this branch and on `main`: the output is identical. | [branch](../evidence/scenarios/s5-repo-local.txt), [main](../evidence/scenarios/s5-repo-local-on-main.txt) |
| `b1-baseline-today.sh` | Today's behavior. Run it with `OPENSPEC_BIN` pointing at a build of `main`. | [b1](../evidence/scenarios/b1-baseline-today.txt) |
| `x1-git-patch-alternative.sh` | The rejected alternative: carrying updates as Git patches. | [x1](../evidence/scenarios/x1-git-patch-alternative.txt) |
| `x2-released-cli.sh` | What a released CLI does with a delta for another root. Needs `OLD_BIN`. | [x2](../evidence/scenarios/x2-released-cli.txt) |

`lib.sh` is the shared fixture. Source it, do not run it. Its `adopt` function is the whole owner-side handover: `git fetch`, `git archive`, `mv`.

[v1/](v1/) holds the scripts for the first prototype, including the three that reproduce its defects.

## Agent runs

These need the `claude` and `codex` CLIs and cost real tokens.

1. **Build the fixture:** `OPENSPEC_BIN="$PWD/bin/openspec.js" LAB=<lab> sh lab/agents-setup.sh`
2. **Start a session:** `sh lab/run-claude.sh <lab> <dir> <name> "<prompt>"` or `sh lab/run-codex.sh ...`
3. **Move the shared spec between sessions:** `sh lab/agents-owners-move.sh <lab>`
4. **Read a session:** `python3 lab/condense-transcript.py <lab>/transcripts/<name>.jsonl <lab>`

The prompts are in [../evidence/agents/PROMPTS.md](../evidence/agents/PROMPTS.md).

`run-claude.sh` leaves out user-level settings, skills and MCP servers, so a session only has the skills `openspec init` installed in the lab repo from this build. Without that, a headless session loads the released skills from your home folder and never reads the ones under test.

`r1-representation-fixture.sh <delta|copy|prose|nobase>` builds the fixture for the representation comparison, and `r1-check.sh <lab>` grades what each owner-side session left in the spec repo.
