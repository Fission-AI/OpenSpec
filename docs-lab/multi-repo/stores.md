# Stores (beta)

> Plan changes that span repositories: one store, many repos.

OpenSpec normally lives inside one repo: an `openspec/` folder next to the code it plans. A store moves that folder into a repository of its own, and several code repos can share it.

After a one-time setup on each machine, commands like `status`, `new change`, and `archive` can work in the store from any directory.

```
         team-plans  (a store: OpenSpec in its own repo)
         ├── .openspec-store/store.yaml   the store's name
         └── openspec/
             ├── specs/
             └── changes/
                   ▲
                   │ set up once on each machine,
                   │ shared by pushing and cloning like any repo
     ┌─────────────┼─────────────┐
     │             │             │
 web-app       api-server     mobile-app
(code repo)   (code repo)    (code repo)
```

You share a store with git, the same way you share code: commit, push, pull, and review it yourself. Specs and changes get branches and pull requests the same way code does.

## When you need one

Two common reasons to use a store:

- **Frontend and backend in separate repos**: one feature touches both, and the plan needs a single home instead of two halves.

  ```
        shop-plans  (store)
        └── openspec/changes/add-discounts/    one plan for the feature
                  ▲
        ┌─────────┴─────────┐
        │                   │
    storefront             api
  (frontend repo)     (backend repo)
  ```

- **One product, several client repos**: Android, iOS, and web ship from their own repos but share one expected behavior. A spec describes behavior, not implementation, so one spec serves all three.

  ```
          product-specs  (store)
          └── openspec/specs/checkout/spec.md    the expected behavior
                    ▲
      ┌─────────────┼─────────────┐
      │             │             │
  android-app    ios-app       web-app
  (code repo)   (code repo)   (code repo)
  ```

You can have more than one store, though we recommend keeping the count low.

## Set up a store

One person creates the store, then everyone else joins it.

1. **Create the store** (one person, once per team). Run `openspec store setup` and answer the prompts:

   ```bash
   # run from anywhere; it asks what to create and where
   openspec store setup
   ```
   
   It asks three questions:
   
   - **Store name**: `team-plans`
   - **Where should this store live?**: pre-filled with `~/openspec/<name>`, press Enter to accept it or type another path
   - **Create this store?**: shows what it's about to make, answer `Yes`
   
   Then it reports what it created:
   
   ```yaml
   Store ready: team-plans
   Location: ~/openspec/team-plans
   OpenSpec root: ready
   Registry: registered
   
   Next: run normal OpenSpec commands against this store, for example:
     openspec new change <change-id> --store team-plans
   Share this store by committing and pushing it like any Git repo.
   ```

2. **Push it to your git host.** Create an empty `team-plans` repo on your host first. Setup doesn't add a git remote, so connect the store to that repo, then push:

   ```bash
   # connect the store to the empty repo on your git host
   cd ~/openspec/team-plans
   git remote add origin git@github.com:acme/team-plans.git

   # publish it
   git push -u origin main
   ```
   
3. **Join the store** (every teammate, once per machine):
   
   ```bash
   # get the store onto your machine
   git clone git@github.com:acme/team-plans.git ~/openspec/team-plans
   
   # tell OpenSpec where it lives
   openspec store register ~/openspec/team-plans
   ```

   ```yaml
   Store registered: team-plans
   Location: /Users/you/openspec/team-plans
   OpenSpec root: ready
   Registry: registered
   ```
   
   Registering tells your machine where this store lives. The store's name is already committed inside it, in `.openspec-store/store.yaml`. Setup registered the creator's copy, so only cloned copies need this step.
   
4. **Confirm it worked**, from any directory:
   
   ```bash
   # any OpenSpec command reaches the store by name
   openspec status --store team-plans
   ```

   ```yaml
   Using OpenSpec root: team-plans (/Users/you/openspec/team-plans)
   No active changes. Create one with: openspec new change <name> --store team-plans
   ```
   
## Types of setups

OpenSpec has three setups. The rest of this page uses these names:

- **repo-local**: OpenSpec inside your repo, no store. The default.
- **store-only**: your repo keeps no specs or changes of its own. Everything lives in the store.
- **store-optional**: your project has its own `openspec/` folder and also reaches a store when you ask.

### The default: OpenSpec inside your repo (`repo-local`)

`openspec init` puts an `openspec/` folder next to your code, and that repo's specs and changes live there. No store is involved. This is the setup [Set up your project](../start/setup.md) teaches, and most projects never need another.

```
web-app  (code repo)
└── openspec/
    ├── specs/
    └── changes/
```

### OpenSpec outside your repo, in a store (`store-only`)

The repo keeps no specs or changes of its own. Everything it plans lives in the store, and one line in the repo's config connects the two.

Common when one team builds all the repos and plans in one place. The [examples above](#when-you-need-one) all have this shape.

```
team-plans  (store)
└── openspec/
    ├── specs/       the repo's specs live here
    └── changes/     its changes too
          ▲
          │ store: team-plans   (the connecting line)
web-app  (code repo)
└── openspec/
    └── config.yaml    nothing else
```

### OpenSpec in your repo and in a store (`store-optional`)

The repo stays repo-local for its own work, while the store holds the shared specs and changes. Inside the repo, OpenSpec uses your project's `openspec/` folder, and reaches the store only when you pass `--store`.

Common when a repo used OpenSpec before the store existed, or when a mostly independent repo only occasionally touches shared work.

```
team-plans  (store)
└── openspec/          the shared specs and changes
          ▲
          │ only when you pass --store team-plans
web-app  (code repo)
└── openspec/          this repo's own
    ├── config.yaml
    ├── specs/
    └── changes/
```

A repo can start repo-local and move its specs and changes into the store later. [Move a repo's specs and changes into the store](#move-a-repos-specs-and-changes-into-the-store) shows how.

## Where artifacts get created when using stores

When you use a store, OpenSpec also has to decide where the artifacts get created. It depends on your setup:

- **store-only** (your project only writes to the store): every artifact is created in the store. The `store:` line below records that.
- **store-optional** (your project has its own `openspec/` folder and also uses a store): artifacts are created in your project, unless you name the store in your request or pass `--store` for that change. Your agent then carries the flag through the rest of the workflow.

OpenSpec writes artifacts to one of two places: your project's `openspec/` folder, or the store's. It picks in this order, and the first option that applies wins:

1. **`--store <id>` on a command.** Always wins, from any directory. Inside a checkout of that store it uses that checkout. In a project with [`checkout: dedicated`](#a-separate-store-checkout-for-each-copy-of-your-repo) for that store it uses the project's bound checkout. Anywhere else it uses the registered checkout.
2. **Your project's `openspec/` folder.** If your project has its own `specs/` or `changes/` folders, OpenSpec uses them.
3. **The `store:` line in your project.** How a store-only project records its store.
4. **`defaultStore` on your machine.** The fallback when none of the above applies.

If none of these applies and you have registered stores, the command fails and lists them. When one store's id matches your repo's name in its `origin` remote, the error names that store and the `store:` line that selects it. OpenSpec never picks a store by name on its own, because repos in different organizations can share a name.

When OpenSpec selects a store, it prints `Using OpenSpec root: ...` before the command output.

### The `store:` line (store-only projects)

Add one line to your project's `openspec/config.yaml`:

```yaml
# web-app/openspec/config.yaml
store: team-plans
```

Everything you or your agent run inside your project now uses the store, with no flag to type:

```bash
# inside web-app, connected
openspec status
```

```yaml
Using OpenSpec root: team-plans (/Users/you/openspec/team-plans)
No active changes. Create one with: openspec new change <name> --store team-plans
```

- **Without the line**: run a plain command in a store-only project and OpenSpec stops with an error listing your registered stores.
- **Commit it**: teammates who clone your project get the line too. They still need the store registered on their machine ([step 3 of Set up a store](#set-up-a-store)), or OpenSpec errors and tells them to register it.
- **Next to real folders**: if your project also has `specs/` or `changes/` folders, OpenSpec uses those and ignores the line, with a warning.

### Install integrations in a store-only repo

Run init from the code repo's root to install AI tool integration files without moving planning back into that repo:

```bash
# inside web-app, at the repository root
openspec init --scope project --tools claude
```

- **Integration files**: written in the code repo. Without `--scope project`, a new setup puts the skills on your machine instead and the repo gets none.
- **`openspec/config.yaml`**: preserved byte-for-byte, including the `store:` line.
- **`openspec/specs/` and `openspec/changes/`**: not created in the code repo.

OpenSpec refuses this command from a subdirectory of the code repo. Run it from the repository root.

OpenSpec also refuses `--language` here because the language belongs in the external store's config. Run init in the store root or edit that config directly.

### A separate store checkout for each copy of your repo

Use this when several agents work at once, each in its own Git worktree or clone of your code repo. With a plain `store:` line they all write into the one registered store folder, and their Git work collides.

Change the `store:` line to a map and commit it:

```yaml
# web-app/openspec/config.yaml
store:
  id: team-plans
  checkout: dedicated
```

- **`checkout: dedicated`**: each copy of the repo uses its own checkout of the store.
- **`checkout: shared`**: every copy uses the registered checkout. A plain `store: team-plans` line means the same.

After that, prompt your agent as usual:

1. **The first OpenSpec command in a new copy fails.** The error is `store_checkout_unbound`, and its `fix` tells the agent what to do.
2. **The agent creates a checkout of the store and binds it.** It tells you where it put the checkout.
3. **Later sessions in that copy reuse it.**

If the agent can't create a checkout, it stops and tells you what it needs.

The agent picks the location. When nothing says otherwise, it clones the store into `openspec/.local/<store-id>` inside the repo copy. OpenSpec never creates, moves, or deletes a checkout, and it never picks a branch.

#### Bind a checkout yourself

Run `openspec store bind` with the path of a checkout you made:

```bash
# inside one copy of web-app
git clone git@github.com:acme/team-plans.git openspec/.local/team-plans
openspec store bind openspec/.local/team-plans
```

```
Bound store 'team-plans' for /Users/you/work/web-app to /Users/you/work/web-app/openspec/.local/team-plans
Binding file: /Users/you/work/web-app/openspec/.local/store-checkout.yaml
```

- **Setup scripts**: run the same two steps from the script or agent hook that creates your worktrees, and the agent never sees the error.
- **Any checkout of the store works**: a clone or a Git worktree, inside the repo copy or outside it.
- **The registered checkout is refused**: it is the shared one.
- **No registration needed**: the store doesn't have to be registered on the machine. A CI job can clone the two repos and bind.
- **Switch checkouts**: run `openspec store unbind`, then bind the new path. Unbind never deletes the checkout.

The binding lives in `openspec/.local/store-checkout.yaml`. The `openspec/.local/` folder ignores itself in Git, so nothing in it is committed and your `.gitignore` stays as it is.

#### Before you opt in

- **Every CLI that touches the project must support the map form.** An older CLI stops with an error that says the store key must be a string.
- **A checkout inside the repo copy is deleted with it.** `git worktree remove` removes the worktree without `--force`, including planning commits you haven't pushed.
- **A Git submodule with no `openspec/` folder of its own fails.** OpenSpec treats it as a separate checkout nested in your project, and commands run inside it stop with `store_checkout_project_mismatch`.
- **Reads fail too.** `openspec list` in a copy with no checkout fails the same way a write does, so an agent never reads another copy's planning files.

#### When a command fails

| Code | Meaning | What to do |
|---|---|---|
| `store_checkout_unbound` | This copy has no checkout yet. | Your agent creates one and binds it. You can also [bind one yourself](#bind-a-checkout-yourself). |
| `store_checkout_binding_invalid` | The bound checkout is missing, unhealthy, belongs to another store, is the registered checkout, or the binding was made for another folder. | Check the old checkout for unpushed work. Then run `openspec store unbind` and bind a checkout. |
| `store_checkout_project_mismatch` | The command ran in a Git checkout nested inside the project, and that checkout has no `openspec/` folder. | Run the command from the project, or bring `openspec/config.yaml` into the nested checkout. |

A copied or moved repo folder reports `store_checkout_binding_invalid`, because the binding records the folder it was made for.

`openspec doctor` shows the bound checkout and the binding file.

### `defaultStore` on your machine

Set it once if every project you work in uses the same store. OpenSpec falls back to it when it finds no flag, no local `openspec/` folder, and no `store:` line:

```bash
# use team-plans whenever nothing else names a store
openspec config set defaultStore team-plans

# undo it
openspec config unset defaultStore
```

**Commands that stay local.** `init`, `update`, `templates`, `schemas`, and the `openspec schema` subcommands act on the current directory only and take no `--store`.

## Move a repo's specs and changes into the store

To take a repo from repo-local to store-only:

1. Move everything in the repo's `openspec/specs/` and `openspec/changes/` into the same folders in the store.
2. Delete the now-empty folders, so the repo's `openspec/` folder holds only `config.yaml`.
3. Add the `store:` line to that `config.yaml`.

`openspec status` inside the repo now starts with `Using OpenSpec root: team-plans`.

## Work in the store

The workflows don't change, for you or for your agent. Propose, apply, and archive run the way they always do. The only difference is where the artifacts get created, and [the section above](#where-artifacts-get-created-when-using-stores) covers that.

Create a change from inside a store-only repo and it lands in the store:

```bash
# inside web-app; the store: line routes this to team-plans
openspec new change add-login
```

```yaml
Using OpenSpec root: team-plans (/Users/you/openspec/team-plans)
Created change 'add-login' at /Users/you/openspec/team-plans/openspec/changes/add-login/
Schema: spec-driven
Next: openspec status --change add-login --store team-plans
```

- **Where it went**: into the store repo, not next to your code.
- **Sharing it**: the change exists only in your checkout until you commit and push the store repo. Teammates see it when they pull. The same goes for every artifact the workflows write.
- **Paths in the docs**: wherever the docs show an `openspec/` path, in a store setup that folder is the store's.

When artifacts get created somewhere you didn't expect, `openspec doctor` checks your setup without changing anything and prints a fix for each finding:

```bash
# check the current root and its stores
openspec doctor
```

```yaml
Doctor

Root
  Location: /Users/you/openspec/team-plans
  OpenSpec root: ok
  Store: team-plans (metadata ok)

References
  (none declared)
```

`openspec context` lists the root and stores your current directory works with, when you want the same picture without the checks.

To open the store and a repo in one editor window, so your agent can read both, see [Worksets (beta)](worksets.md).

## Read specs from another store

Your repo can keep its own `openspec/` folder and still let your agent read another store's specs. Declare that store under `references:` in the repo's `openspec/config.yaml`:

```yaml
# api-server/openspec/config.yaml
references:
  - team-plans
```

References are read-only. Your work stays in your repo, and the reference only changes what your agent is told.

When a workflow creates an artifact, its instructions gain an index of the referenced store's specs, each with a one-line summary and the exact command to fetch it:

```xml
<referenced_stores>
<!-- Read-only upstream context. Fetch what you need; cite what you use. -->
Store team-plans (/Users/you/openspec/team-plans):
  - payments: Rules for charging and refunding customers.
  Fetch: openspec show <spec-id> --type spec --store team-plans
</referenced_stores>
```

A reference can also carry the store's clone URL, for machines that don't have that store yet:

```yaml
references:
  - team-plans
  - { id: design-system, remote: "git@github.com:acme/design-system.git" }
```

With the URL declared, `openspec doctor` turns a missing store into a pasteable fix:

```yaml
# output wrapped to fit
References
  - team-plans: ok (/Users/you/openspec/team-plans)
  - design-system: Referenced store 'design-system' is not registered on this machine.
    Fix: git clone -- git@github.com:acme/design-system.git '/Users/you/openspec/design-system' &&
         openspec store register '/Users/you/openspec/design-system' --id design-system
```

## Beta limits

- **The shape may change**: command names, flags, and file formats can change between releases. Re-read this page after upgrading.
- **No sync, by design**: OpenSpec never clones, pulls, or pushes. A stale checkout shows stale specs until you pull, and references are read from whatever is on disk.
- **One checkout per store name**: registering a second folder under a name that's already registered fails, with a hint to run `openspec store unregister` first.
