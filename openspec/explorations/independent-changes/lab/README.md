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
| `s1-three-changes.sh` | Three changes to one shared spec from three worktrees: non-overlapping, overlapping, and a conflict of meaning. | [s1](../evidence/scenarios/s1-three-changes.txt) |
| `s2-timing.sh` | The spec moves while a change is planned, an update is prepared but not merged, and work is archived before the owners have looked. | [s2](../evidence/scenarios/s2-timing.txt) |
| `s3-environments.sh` | Read-only, shallow and missing checkouts of the shared spec repo. | [s3](../evidence/scenarios/s3-environments.txt) |
| `s4-monorepo.sh` | Two `openspec/` folders in one repository, linked by a `path` reference. No store. | [s4](../evidence/scenarios/s4-monorepo.txt) |
| `s5-repo-local.sh` | Specs and code in one repo. Run on this branch and on `main`: the output is identical. | [branch](../evidence/scenarios/s5-repo-local.txt), [main](../evidence/scenarios/s5-repo-local-on-main.txt) |
| `s6-lifecycle.sh` | Archive, delete the branch, come back later. The owners take one requirement with a plain edit and decline another. | [s6](../evidence/scenarios/s6-lifecycle.txt) |
| `s7-identity.sh` | The same spec name in two roots, a renamed reference, a reference pointed at a different repo, a renamed spec. | [s7](../evidence/scenarios/s7-identity.txt) |
| `s8-safety.sh` | Archive refuses to overwrite a requirement that changed. Without a revision line the same command overwrites it. | [s8](../evidence/scenarios/s8-safety.txt) |
| `x2-released-cli.sh` | What a released CLI does with changes that carry proposed updates. Needs `OLD_BIN`. | [x2](../evidence/scenarios/x2-released-cli.txt) |
| `b1-baseline-today.sh` | Today's behavior, from the second round. Run it with `OPENSPEC_BIN` pointing at a build of `main`. | [b1](../evidence/scenarios/b1-baseline-today.txt) |
| `x1-git-patch-alternative.sh` | A rejected alternative from the first round: carrying updates as Git patches. | [x1](../evidence/scenarios/x1-git-patch-alternative.txt) |

`lib.sh` is the shared fixture. Source it, do not run it.

[v2/](v2/) and [v1/](v1/) hold the scripts for the earlier prototypes.

## Agent runs

These need the `claude` and `codex` CLIs and cost real tokens.

1. **Build the fixture.** It replays two real pull requests against OpenSpec's own `ai-tool-paths` spec. `STAGE` picks how far the story has gone: `plan`, `implement`, `owner` or `later`.

   ```bash
   OPENSPEC_BIN="$PWD/bin/openspec.js" LAB=<empty folder> STAGE=implement sh openspec/explorations/independent-changes/lab/agents-real-setup.sh
   ```

2. **Start a session** in `<lab>/tool-registry` (the developer) or `<lab>/owner-clone` (the spec's owners).

   ```bash
   MODEL=haiku sh openspec/explorations/independent-changes/lab/run-claude.sh <lab> <lab>/tool-registry <name> "Implement this change."
   ```

   `run-codex.sh` takes the same arguments.

3. **Condense the transcript.**

   ```bash
   python3 openspec/explorations/independent-changes/lab/condense-transcript.py <lab>/transcripts/<name>.jsonl <lab> <name>
   ```

The prompts used are in [../experiments.md](../experiments.md). Both runners keep the machine's installed OpenSpec skills and CLI out of the session, so a session only sees what the lab installed.
