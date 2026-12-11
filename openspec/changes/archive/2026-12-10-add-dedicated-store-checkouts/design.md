## Context

Root resolution lives in `src/core/root-selection.ts`. A config-only `openspec/` folder with a `store:` key is a pointer to a store, and the resolver maps the store id to the one checkout the machine registry knows. Issue #2390 settles the product decisions for a per-directory checkout. Draft PR #2391 is a throwaway prototype of them. This design keeps the prototype's error codes and `fix` wording, which were tuned against agent runs, and records where the build differs.

## Goals / Non-Goals

**Goals:**

- A dedicated project never reads from or writes to the registered checkout.
- One resolver path decides, so every command (reads included) behaves the same.
- An agent can recover from a missing binding using only the error it received.
- Projects on the plain `store: <id>` form see no change.

**Non-Goals:**

- Git work of any kind. OpenSpec validates and records a path. The agent or the team's tooling creates the checkout.
- Branch choice, checkout cleanup, ownership tracking, and dedicated checkouts for `references:`.

## Decisions

**The pointer read carries the checkout mode.** `readStorePointer` parses both shapes through one strict function. A bad map is a third `malformed` reason (`invalid_map`) on the existing `invalid_store_pointer` path, so init, doctor, and `store register` report it through code they already have. `readProjectConfig` accepts the map too, so the resilient reader does not warn about a valid config.

**Binding state is its own module.** `src/core/store/binding.ts` owns the file format and location (`openspec/.local/store-checkout.yaml`, `version: 1`, `store`, `path`, `project`) and the self-ignoring `.gitignore`. `src/core/store/bind.ts` owns the bind and unbind operations. The resolver only reads.

**The binding records the project path.** A copied or moved project directory carries its `openspec/.local/` along. Comparing the recorded project path with the current one turns that into `store_checkout_binding_invalid` instead of two directories silently sharing a checkout. Sharing on purpose stays possible by binding twice.

**Missing and broken are different codes.** An agent may create a checkout for `store_checkout_unbound`. It must stop on `store_checkout_binding_invalid`, because the old checkout may hold uncommitted planning work.

**The registered checkout is refused at bind only.** `bind` refuses the registered checkout. Resolution does not repeat the check, so commands in a dedicated project do not depend on the registry. A store registered later at an already bound path is not caught. An unregistered store skips the check, since registration is optional.

**Bind and resolution share one checkout check** (`checkStoreCheckout`), so a path bind accepts is one resolution accepts.

**Git boundary by `.git` entry.** Walking up from the working directory to the declaring project, a `.git` file or folder strictly below the project root means the command runs in another Git checkout. This needs no Git process and covers worktrees, clones, and submodules. `bind` and `unbind` apply the same guard, which the prototype did not, so a nested checkout cannot write or remove the outer project's binding.

**`--store` order: enclosing checkout, then binding, then registry.** Skills keep `--store <id>` on follow-up commands and sometimes run them from inside the store. The enclosing checkout is the nearest ancestor with store metadata. It is used only when its id matches and it is healthy. The dedicated path under `--store` reuses the declared-store function, so the error text is the same with and without the flag.

**The CLI owns recovery policy.** A root diagnostic may carry `recovery: agent` or `recovery: user`. Skills hold one rule for that field and no branch per error code, so a future recoverable error needs no skill change. A missing field never means permission to act. Only the three dedicated checkout errors set it. Moving other errors to this contract is #2393.

**Dedicated errors are not wrapped with `Declared in <config>:`.** They are about this directory's checkout, not the declaration, and the skills' older broken-store rule matches that prefix. The same diagnostic is returned with and without `--store`.

**Init skips resolution for dedicated projects.** Init only needs to know the project is a pointer. Resolving would fail on a fresh directory, which is exactly when integrations get installed.

**Unbind is lenient about config.** It removes the binding of the nearest project even if the config no longer declares a dedicated store, so a team that switches back to shared can clean up.

**Skills change in one place.** `buildProjectRootGuard` in `src/core/templates/workflows/project-root.ts` feeds every workflow skill and the router. The recovery rule is its first rule.

**A bind never replaces a binding.** The binding file is created exclusively, so a second concurrent bind fails with `store_bind_already_bound` instead of winning silently.

**A registry that cannot be read stops bind.** Bind cannot rule out the shared checkout, so a failed read is not treated as "not registered". Resolution only uses the registry as a hint in the unbound `fix`.

## Risks / Trade-offs

- An older CLI in the same project stops with `invalid_store_pointer`. This is intended and documented: a quiet fallback to the shared checkout would be worse.
- A checkout inside the project is deleted with the project directory, including unpushed planning commits. Documented.
- A submodule with no `openspec/` of its own fails in a dedicated project. Documented.
- `--store <id>` from inside a non-registered checkout now resolves there for every project. This is the #2336 behavior the issue requires.
- Windows: paths are canonicalized with the existing `FileSystemUtils.canonicalizeExistingPath` and compared after canonicalization. No Windows run was possible locally, so CI is the check.
