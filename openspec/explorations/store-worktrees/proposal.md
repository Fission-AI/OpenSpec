# One store, a separate copy per worktree

Recommendation for [#2336](https://github.com/Fission-AI/OpenSpec/issues/2336). Evidence is in [evidence.md](evidence.md). The design is built in the pull request that adds this folder. Where the build differs from this proposal, the section [What changed in the build](#what-changed-in-the-build) says so.

## Recommendation

Build three small things, in this order.

1. **Stay in the checkout you are standing in.** When a command names a store and runs inside a checkout of that store, use that checkout. This fixes the one failure a user has reported (#1714) and needs no configuration.
2. **Let a project say where its copy of a store lives.** Add an optional `path` to the existing `store:` and `references:` declarations in `openspec/config.yaml`. The path is relative to the project. When a path is declared, that is the only place commands act. A missing or wrong checkout stops the command and prints the command that fixes it.
3. **Teach the existing skill one recovery step.** When the checkout is missing, the agent runs the printed fix and carries on.

Do not build `openspec store bind`, `unbind`, a `store-paths.yaml` file, an owner marker, or a `binding: required` policy. The declared path replaces all five.

The whole configuration is this.

```yaml
# app/openspec/config.yaml (committed)
store:
  id: team-specs
  path: .planning
```

```gitignore
# app/.gitignore (committed)
.planning
```

Every worktree of `app` then has its own copy of `team-specs` at `.planning/` inside it. Nothing is stored per worktree and nothing is stored per machine.

## The problem in plain words

A store is a planning repo with a name. A code repo says "my plans live in `team-specs`". The machine keeps one address for that name. So every worktree of the code repo writes its plans into the same folder, on the same branch.

Run two agents on two features and their plans share one working tree. Two changes with the same name collide. Archiving one rewrites spec files the other is reading. A plan cannot ride its own branch to its own pull request.

A second problem is already reported. Stand inside a second checkout of a store, run a command with `--store team-specs`, and it writes to the registered checkout instead. The generated skills tell agents to add that flag every time.

Both are reproduced in [evidence.md](evidence.md#e1-and-e2-today).

```text
Today                                   Proposed

wt-a ─┐                                 wt-a ── wt-a/.planning   (branch feat-a)
wt-b ─┼─► ~/openspec/team-specs         wt-b ── wt-b/.planning   (branch feat-b)
wt-c ─┘   one folder, one branch        wt-c ── wt-c/.planning   (branch feat-c)

                                        ~/openspec/team-specs    (untouched; the
                                                                  source for new copies)
```

## What it feels like

### Set up once per repo

Add the two lines above and commit them. That is the only setup a team ever does.

### Start a new worktree

Create the worktree any way you like. Then ask for work.

> **You:** Use OpenSpec to propose a change: add a GET /health endpoint.
>
> **Agent:** The store checkout was missing, so I ran the CLI's suggested fix. It created `.planning` on a new `feat-health` branch of the `team-specs` store. I proposed the change `add-health-endpoint`. The artifacts are under `.planning/openspec/changes/add-health-endpoint/`.

This is condensed from a real, fresh Claude Code session that had only the normal OpenSpec skills ([lab/agent-e8-nested-1-propose.txt](lab/agent-e8-nested-1-propose.txt)). The user answered no questions.

What the agent saw before it ran the fix (real output, paths shortened):

```text
$ openspec list --json
{
  "root": null,
  "status": [{
    "code": "store_checkout_missing",
    "message": "Store 'team-specs' has no checkout at /work/feat-health/.planning, where /work/feat-health/openspec/config.yaml places it. Nothing was written.",
    "fix": "git -C /Users/you/openspec/team-specs worktree add /work/feat-health/.planning -b feat-health"
  }]
}
```

The command matches the code branch. If the store already has that branch it checks it out, so a re-created worktree picks up its earlier plans. A detached worktree gets a detached copy.

A worktree tool can run the same one-liner in its setup script so even that step disappears. It is optional.

### Work, close the session, come back tomorrow

```text
$ openspec new change add-login
Using OpenSpec root: team-specs (/work/feat-a/.planning)
Created change 'add-login' at /work/feat-a/.planning/openspec/changes/add-login/
Next: openspec status --change add-login
```

No flags. A new session finds the same checkout because the answer comes from a committed file and the current directory. In the lab, four fresh sessions proposed, implemented and archived one change. The specs landed in that worktree's copy and the registered checkout was untouched.

### Something is wrong

Every broken case stops before writing.

| Situation | What happens |
|---|---|
| No checkout at the declared path | `store_checkout_missing`, with the command that creates it |
| A checkout of a different store is there | "is a checkout of store 'other', not 'team-specs'" |
| The folder exists but is not a store | Identity error naming the path and the config file |
| The `path` value is malformed | `invalid_store_pointer` |
| A teammate runs an older CLI | `invalid_store_pointer`. The released 2.3.0 refuses the new form, so it cannot write to the wrong place. |

### Remove the worktree

Remove it the usual way. The copy goes with it. Other worktrees and the registered checkout are unaffected. If the copy is a git worktree of the store, its committed plans stay on their branch in the store repo.

### Teams that want one shared checkout

Keep `store: team-specs` as a plain string. Nothing changes for them.

## The model

A store has an id. A project selects a store. Those two exist today. The new part is one rule for turning an id into a folder:

1. If the project you are in declares a path for that id, use that path and nothing else.
2. Otherwise, if you are standing inside a checkout of that id, use it.
3. Otherwise, use the machine registration, as today.

"The project you are in" is the nearest `openspec/` folder above the current directory. That walk already exists. There is no second walk, no parent lookup and no merging.

`store:`, `--store` and `references:` all go through this rule.

## Where I agree and disagree with the consolidated direction

I agree with most of the reasoning and disagree with most of the surface area.

| Consolidated direction | Recommendation | Why |
|---|---|---|
| Identity, selection and location are separate questions | Keep | It is the right split. |
| One resolver, original working context, fail closed | Keep | Built in the prototype. |
| Prefer the enclosing checkout | Keep, and ship it first | It is the only user-reported failure. The direction lists it as something to "consider". |
| Paths go in a separate `store-paths.yaml` | Put `path` on the existing declaration | A project-relative path is a durable layout rule, so it has the same lifetime as `store:`. `references:` already takes `{id, remote}`. |
| `openspec store bind` writes an ignored per-worktree file | Drop | One setup per worktree, forever. A rule needs one setup per repo. |
| Owner marker to detect copied files | Drop | Only absolute paths go stale when copied. A relative path copied into a new worktree still points inside the new worktree. Tested. |
| `binding: required` to stop fallback | Drop | Declaring a path already means "here and nowhere else". |
| Ignore-file management, `--replace`, locking, `unbind` | Drop | There is no local state to manage. |
| Hints carry `--store <id>` | Keep | The flag now resolves through the same order as the pointer, so a flagged command inside the project lands in the same copy. |
| Agent asks before establishing a connection | Agent runs the printed fix and reports | The team already chose the layout in committed config. |
| Planning checkout can be anywhere | Works, through any relative path or a symlink | See trade-offs. |

## Why this and not `bind`

**Nobody has asked for per-worktree binding.** A sweep of issues and discussions found zero outside users asking for a separate store checkout per code worktree. One user asked for the enclosing-checkout fix (#1714). One asked for committed relative paths with no registration (#1950). That argues for the smallest design that covers the scenario.

**External checkouts are where agents get stuck.** With today's layout a fresh Claude Code session was denied the write to the store and stopped, because the store is outside its workspace. Codex's sandbox blocks the same write. A copy inside the worktree needs no grant. `bind` points at external folders by design, so every new planning checkout would need a new grant.

**Local binding state fails in the two ways the issue worries about.** A new worktree does not inherit an ignored file, so it falls back to the shared checkout silently. And Claude Code's `.worktreeinclude` copied an ignored binding file into a new worktree byte for byte, absolute path included. The direction answers these with two more features. A committed relative path has neither problem.

**It is much smaller.** The prototype is 5 files and about 340 added lines, including skill text. It adds no commands and no files. #2080 was 28 files and 4,600 lines.

## Decisions and trade-offs

| Decision | Reversible? | Cost |
|---|---|---|
| `path` on the declaration, relative to the project | Config format, so it is a long-term commitment once released | Whoever adopts it adopts it for the whole team. |
| A declared path never falls back | Yes, could be loosened later | A new worktree fails once until its copy exists. |
| No per-worktree local state | Yes, `bind` can be added later on the same resolver | One developer cannot opt in alone without committing config. |
| Agent runs the fix without asking | Yes, it is one sentence in a template | It creates a branch in the store repo. |

Two costs deserve plain statement.

**Uncommitted plans inside the worktree die with the worktree.** `git worktree remove` does not warn about ignored files. In the lab I lost an archived change exactly this way. Repo-local `openspec/` does not have this problem because untracked files block removal. Teams that want plans to outlive the worktree can make `.planning` a symlink to an external checkout, and then they accept the permission prompts that come with it.

**A layout rule is a team decision.** A developer on a team that has not adopted it has no safe personal option in this version. If that need shows up, add the same rule to the machine config (`this store lives at <path> inside each project`). It plugs into step 1 of the resolver.

## Technical design

- **Parsing** (`src/core/project-config.ts`). `store:` accepts a string or `{id, path?, remote?}`. `references:` entries accept `path`. Unknown keys in the `store:` mapping are an error.
- **Resolver** (`src/core/root-selection.ts`). `resolveStoreRoot(id, startPath)` implements the three steps. The start path is captured once and passed down. Every branch calls the existing identity and health inspection.
- **References** (`src/core/references.ts`). An entry with a `path` resolves against the root whose config declares it and never consults the registry. Failures stay warnings, as today.
- **Output.** The JSON `root` block gains `store_location: {source: project|enclosing|registry, defined_in?}`. Nothing else changes shape. The `Using OpenSpec root:` line stays.
- **Errors.** New code `store_checkout_missing` with `fix`. The fix is built only on the failure path. It uses the registered checkout as the source for `git worktree add`, or the declared `remote` for `git clone`.
- **Reads only.** Resolution creates nothing and runs no git on the success path.
- **Registry commands** (`register`, `unregister`, `remove`, `setup`) are untouched. A declared path is not a registration, so there is nothing to shadow.

Guarantees, and their limits:

- Inside a project that declares a path, every command acts on that path or fails. This holds from subdirectories, through symlinks, with `--store`, and with old skill text. All four were tested.
- Inside a store checkout, naming its own id never leaves it.
- A command run outside any project with `--store <id>` uses the registry. OpenSpec cannot know which worktree you meant.
- Run from inside the planning copy, a command finds the right plans but does not know which code project it belongs to. In every test run the agent ran OpenSpec from the project.
- Nothing here isolates git merges. Two plan branches that archive into the same spec file merge like any two branches.

## Compatibility

- String `store:` and plain `references:` behave exactly as before. 173 of 174 existing resolver tests pass unchanged. The one failure is an error sentence I reworded.
- Older CLIs refuse the mapping form of `store:`. They ignore `path` on a reference and read from the registered checkout, which is read-only context.
- No migration. No registry format change.

## What changed in the build

The whole design shipped in one pull request instead of three slices. Three things differ from the text above.

- **Hints keep `--store <id>`.** The flag resolves through the same order as the `store:` line, so inside the project it lands in the same copy. Dropping it would have changed output that tests and docs pin, for no gain.
- **`store_location` is reported only for a declared path or an enclosing checkout.** Registry lookups keep their exact JSON shape.
- **The fix handles a branch that is in use.** Git refuses one branch in two worktrees. When the store already has the project's branch checked out, the fix creates a branch named after the project folder and the branch, for example `web-app-main`.

The paired-worktree lab ([lab/e4-paired-worktrees.sh](lab/e4-paired-worktrees.sh)) became `test/commands/store-checkout-location.test.ts` and `test/core/store-checkout-location.test.ts`.

## What is not validated

- **Windows.** Nothing was run on Windows. Relative paths and directory junctions should work and need tests.
- **Codex with a model.** The sandbox was tested directly, without a model in the loop. In it, `git worktree add` from an external repo is blocked, so the first fix needs one approval or a clone.
- **Conductor, Cursor, T3 Code, VS Code.** Their behavior comes from their docs, not from running them.
- **Demand.** No outside user has asked for this layout. If the next few store users want a shared checkout plus better apply-time routing instead, the enclosing-checkout rule alone may have been enough.
- **#2340.** If specs become directly editable on feature branches for single-repo projects, this feature matters only to multi-repo store users.

I would reconsider dropping `bind` if users show up who cannot commit a layout rule and cannot use a symlink, or if tools start creating planning checkouts at paths they choose themselves.

## Non-goals

No git worktree management in the CLI. No branch matching. No cloning or syncing. No ancestor registry. No session state. No environment variable. No change to archive.
