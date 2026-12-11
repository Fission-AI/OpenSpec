## Why

One store id resolves to one checkout per machine. When several agents work in parallel, each in its own copy of the code repo (Git worktrees or separate clones), they all write planning files into that one store checkout and their Git work collides. Users should be able to prompt their agents normally without thinking about worktrees or planning branches (#2390).

## What Changes

- New map form for the `store:` key in `openspec/config.yaml`. `store: { id, checkout: dedicated }` asks for a store checkout that belongs to one project directory. The plain `store: <id>` form and `checkout: shared` keep today's behavior.
- A binding records which store checkout a project directory uses. It lives in `openspec/.local/` inside the project, a folder that ignores itself in Git.
- New commands `openspec store bind <path>` and `openspec store unbind`. Only these commands write or remove a binding. They never create, move, or delete a checkout.
- Every command that resolves a planning root in a dedicated project uses the bound checkout. With no binding it fails with `store_checkout_unbound`. With a broken binding it fails with `store_checkout_binding_invalid`. Inside a nested Git checkout that has no `openspec/` of its own it fails with `store_checkout_project_mismatch`. It never falls back to the shared checkout.
- `--store <id>` follows the binding when run from a dedicated project that declares that store, and uses the enclosing checkout when run from inside a checkout of that store.
- The unbound error carries a `fix` an agent can follow and a `store` object with the facts (store id, project directory, and the registered checkout and remote when the machine has them).
- Root errors may carry `recovery`. `agent` means the agent follows the `fix` and retries. `user` means it stops and reports. The unbound error is `agent`. The other two are `user`.
- Workflow skills and the router get one rule for `recovery`, with no branch per error code.
- `openspec init` installs integrations in a dedicated project that has no binding yet.
- `openspec doctor` shows the bound checkout and the binding file.
- User docs cover setup, the setup-script option, and the notes teams need before opting in.

Out of scope: choosing or syncing branches, checkout cleanup, tracking which directories use a checkout, dedicated checkouts for `references:`, and lighter provisioning for read-only workflows.

## Capabilities

### New Capabilities

- `store-checkout-binding`: declare a dedicated store checkout per project directory, bind and unbind a checkout, resolve commands to the bound checkout, and report missing or broken bindings in a form agents can act on.

### Modified Capabilities

- `cli-init`: init installs integrations in a project that declares a dedicated store checkout and has no binding yet.

## Impact

- Config: `store:` accepts a map with `id` and an optional `checkout`. An unknown key or value in the map is an error. A CLI that predates the map form stops with `invalid_store_pointer`, so every CLI that touches the project must support it.
- CLI: new `openspec store bind` and `openspec store unbind`. `root.binding` appears in JSON output when the root is a dedicated checkout. Root errors may carry a `store` object.
- Behavior change for every project: `--store <id>` run from inside a checkout of that store now uses that checkout instead of the registered one (#2336).
- Skills: the shared project check in every workflow skill and the router gains one rule for diagnostics that carry `recovery`.
- Docs: stores guide, CLI reference, project config reference, and troubleshooting.
