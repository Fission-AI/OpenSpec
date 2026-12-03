# Store checkout bindings

## What a developer sees

A store is a repository containing OpenSpec planning files. Its ID travels with the repository. Git can make ten checkouts with that ID, and all ten are valid. The code project supplies the missing fact about which one to use.

| Moment | Experience |
| --- | --- |
| Team first adopts stores | Create the planning repository using existing store setup. Commit its identity. Choose shared, portable or per-checkout setup in the consuming code repo. |
| Start a feature | “Use the planning checkout at ../planning-violet.” The agent binds that existing directory and reports both absolute paths. If the user requested a new checkout, the agent can prepare one with ordinary Git after the source and baseline are clear. |
| Several targets are plausible | Ask “Which planning checkout should this feature use?” A branch name or matching folder name supplies insufficient evidence. |
| Work and resume | Run OpenSpec from the code project or one of its subdirectories. The CLI returns absolute planning paths and, where the project declares this store, the implementation root. A fresh agent needs only the change name. |
| Something breaks | Report the selected ID, configured location, owning project and repair. A missing required mapping, unreadable file, invalid identity or unhealthy target stops writes. A failed reference is unavailable with a warning. |
| Finish | Archive updates the canonical specs in the selected planning checkout. Integrate the code and planning branches through their usual Git reviews. Removing the code worktree disposes of the local connection. |

### Three setups

```yaml
# Shared checkout, as supported today
# app/openspec/config.yaml
store: plans
```

For teams that require an explicit location in every workspace, commit the following declaration. A missing map now blocks both ordinary commands and an explicit selection of `plans`.

```yaml
# app/openspec/config.yaml
store: { id: plans, binding: required }
```

A fixed layout can satisfy that declaration in Git. Relative paths start at the project directory containing `openspec/`. Absolute paths are also valid. Use a relative path for layouts meant to travel across machines. From `workspace/app/`, this example resolves to `workspace/planning/`. Other IDs in the map can supply references declared by the selected planning root.

```yaml
# app/openspec/checkout/stores.yaml
stores:
  plans: ../planning
  contract: ../api-contract
```

For dynamic worktrees, leave that map out of Git. The following transcript abbreviates directory names and shows the proposed human output.

```console
$ openspec store bind "/planning/violet" --id plans
Connected to plans
Code:  /code/violet
Store: /planning/violet

$ openspec list --json
{"changes":[],"root":{"path":"/planning/violet","source":"declared","store_id":"plans","binding":{"source":"local","defined_in":"/code/violet/openspec/checkout/stores.yaml"}}}
```

Native setup uses the same map format and adds the canonical code directory in an `owner` field. The agent may use `--id` to check the ID the user intended. Binding another ID makes that ID available for explicit selection or as a reference. When a user wants ordinary commands to select it, the agent also verifies the project’s `store:` declaration. Changing that shared declaration is a separate, visible project decision.

### Repair and replacement

| Situation | Recovery |
| --- | --- |
| Planning checkout moved, or a valid connection should change | Show old and new paths. After confirmation run `store bind <new> --replace <old>`. Compare the observed old path under lock. A stale confirmation cannot overwrite another edit. |
| A harness copied a local map | Doctor names the previous code checkout and all inactive IDs. Once the intended target is clear, run `store bind <target> --reset-copied-from <old-code-checkout>`. Recheck the owner under lock, discard the foreign entries in this copy and save only the chosen ID. The original workspace retains its connections. |
| The file is malformed or unreadable | Report its exact path. Restore or correct it, then run doctor again. Commands that could change a global store also stop on an ambiguous target. |
| The agent can read the store but cannot write there | Show the failing path. Open both directories with the necessary permissions, or launch Claude Code or Codex with `--add-dir <planning-checkout>` when the developer authorizes access. A successful bind only verifies discovery and readability. |
| The user wants to disconnect | `store unbind plans` removes the local entry. Required policy makes the next use fail until reconnected. With a legacy string pointer, the ordinary global fallback becomes available again. |

## How to resolve a store

Keep the existing root selection order. An explicit ID wins, then the nearest qualifying planning root or declared store, then the configured global default and existing no-root behavior. A real local planning root keeps precedence over a pointer. A file of paths can supply a location for a default or reference without making its owner a planning root.

For each selected ID, carry the code invocation context into the lookup. Capture the owning project, enclosing checkout and a lazily read snapshot of the map, including its absence. Start at the canonical invocation directory and stop at the nearest project or checkout boundary. An empty nested Git checkout cannot inherit a participating parent’s local connection. Nested source directories within the same project use the same owner. A plain non-Git project with an OpenSpec config also qualifies.

| Evidence for this ID | Result |
| --- | --- |
| Applicable map entry | Resolve its path and verify identity and root health. A conflicting enclosing store with the same ID produces an error. |
| No entry, inside a checkout of that ID | Use and validate the enclosing checkout. A damaged identifiable enclosing store stops explicit selection. |
| Required ID with no applicable location | Report `binding_required` and a repair. |
| Remaining IDs | Use the existing machine registration and its diagnostics. Reference failures retain warning severity. |

```mermaid
flowchart TD
    M{"A mapping for this ID in the code checkout?"}
    M -->|Yes| V["Verify owner, identity and root"]
    M -->|No| E{"Inside a checkout of this ID?"}
    E -->|Yes| V
    E -->|No| R{"Local binding required?"}
    R -->|Yes| F["Stop and show repair"]
    R -->|No| G["Look up machine registration"]
    G --> V
    V -->|Valid| U["Use planning checkout"]
    V -->|Broken or conflicting| F
```

Read the planning root’s config for its rules, references and lifecycle actions. Resolve the *locations* of its referenced IDs in the original code context. A separately launched command from inside the planning checkout has a new origin. It can address the enclosing store, but it cannot recover which of several code projects launched an earlier command. Apply from the declaring code checkout. Preserve an explicitly selected different store in follow-up commands.

## Persistence and interfaces

- One map per project. A portable map has no owner and is edited intentionally. Bind and unbind refuse to overwrite a portable or tracked map. Keep portable and checkout-local override layers out of the first release.
- Create the local map under `openspec/checkout/`. A small untracked `.gitignore` in that directory excludes itself, the map, its lock and the atomic-write temporary files. Check existing tracking and ignore rules before writing. This avoids edits to a linked worktree’s common Git directory and works in a non-Git project. Regular lookups use filesystem reads.
- Validate the target before persistence and use the existing lock and atomic writer for the read-modify-write. Rebinding the same canonical path preserves the file and its timestamp. An explicit replacement checks the previously observed path. Unbind removes only the connection.
- Effective discovery lists an ID once, reports provenance and hides a shadowed global target. Human list and doctor show the diagnostic and repair command even when there are no usable stores. If a local target differs from its machine registration, global removal and unregistration stop and show both paths. The user can manage the registration from outside the bound project. When the paths match, the ordinary cleanup and confirmation rules apply.
- Keep existing JSON envelopes and the existing store rows in projects using only machine registrations. In a binding-aware inventory, each row names its source, including any machine registration. Keep the reason a root was selected in `root.source` and report where a local path came from separately in `binding`. Existing human output already prints the resolved root. Provide structured failure codes and fixes to the router and workflow guards.

### Integration points

| Current source | Production change |
| --- | --- |
| `core/root-selection.ts`, `core/project-config.ts`, `core/planning-home.ts` | Normalize the required declaration in the targeted reader and schema. Share the bounded owner walk, resolution snapshot and existing identity/health inspection. Keep explicit, declared and default selection distinct. |
| `core/references.ts`, `commands/shared-gather.ts`, `core/relationship-health.ts`, `core/working-set.ts` | Resolve each reference through the shared context. Preserve warnings, fetch recipes and existing JSON contracts. A corrupt global registry can degrade global results while local IDs remain usable. |
| `core/store/{operations,registry,foundation}.ts`, `core/file-state.ts`, `cli/commands/store.ts` | Separate effective read targets from machine mutation targets. Reuse locking, atomic writes and diagnostics. Expose paths, failures and provenance through list and both doctor surfaces. |
| `commands/workflow/{new-change,status,instructions}.ts`, `core/lifecycle.ts`, `core/archive.ts` | Carry the original context through instructions, status and archive. Keep lifecycle config in the selected planning root and the declaring code root in implementation guidance. |
| `core/templates/workflows/{router,store-selection,project-root}.ts`, `skills/`, `docs-lab/multi-repo/stores.md` | Teach setup once. Remove duplicate store flags from declared-store hints. Retain explicitly selected alternatives and distinguish an unconfigured repo from a broken connection. Regenerate installed skills from their sources. |

## Boundaries and rollout

The durable contract is ID, owner, target and explicit fallback policy. Human wording and the spelling of diagnostic codes can be adjusted during beta. The tracked declaration, map format and published JSON fields need versioned compatibility once released.

Existing global and repo-local projects require no migration. Pin a CLI release containing this feature in every writer before committing required declarations, including CI and agents, then refresh the installed skills. The old CLI rejected the object form on an ordinary command but an explicit flag still wrote to the global checkout in our replay. A newer skill cannot enforce routing on an older binary.

A valid ID and path identify the location chosen by the user. Two mappings can intentionally point to the same checkout. A replacement checkout at the same path with the same ID is indistinguishable. Shared files deliberately linked inside the planning tree retain their existing filesystem and Archive behavior. Git merges, branch provisioning, external services, agent access and change execution tracking have their own owners. The identity/location split can support future Projects work without coupling this change to it. [Projects](https://github.com/Fission-AI/OpenSpec/issues/2334) · [Execution tracking](https://github.com/Fission-AI/OpenSpec/issues/2335)
