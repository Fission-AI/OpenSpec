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

1. **`--store <id>` on a command.** Always wins, from any directory.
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

## Propose an update to a spec another repo owns

> Experimental. The file format and the output can change.

Your change can stay in your repo, next to the code, and still propose an update to a spec the store owns. Nothing is written to the store while you plan, implement, or archive.

The store must be listed under `references:` in your repo's `openspec/config.yaml`, as in [Read specs from another store](#read-specs-from-another-store).

```
web-app  (code repo, your feature branch)
└── openspec/changes/add-sso/
    ├── proposal.md
    ├── tasks.md
    ├── specs/
    │   └── login-page/spec.md             a delta for web-app's own spec
    └── spec-updates/
        └── team-plans/auth/spec.md        a proposed update to the store's auth spec
```

- **`specs/`**: deltas for your repo's own specs. `openspec archive` applies them.
- **`spec-updates/<name>/`**: proposed updates to specs that `<name>` owns. `<name>` is an entry under `references:`. No OpenSpec command applies them.

### Write the proposed update

Your agent writes the file when the behavior you're changing is described by a referenced spec. It is a delta with one extra first line:

```markdown
<!-- Proposed update to openspec/specs/auth/spec.md in team-plans, written against revision 6683cb5d0c1f4e0b9a7d2c3e4f5a6b7c8d9e0f1a -->

## ADDED Requirements

### Requirement: Enterprise SSO login
```

The line names the spec file and the revision of the store the update was written against. `openspec instructions` prints it, together with a command that reads the spec at that same revision.

A change that only has files under `spec-updates/` is complete. It needs no delta under `specs/`.

### Compare it with the spec

```bash
# inside web-app
openspec status --change add-sso
```

```yaml
Proposed updates to specs another root owns:
  auth in team-plans (written against 6683cb5)
    read from your checkout of team-plans at 6683cb5, branch main
    + Enterprise SSO login: not in the spec
```

Each requirement gets one of four results:

- **`not in the spec`**: the spec doesn't say this yet.
- **`in the spec`**: the spec already reads the way the update proposes.
- **`changed in the spec since <revision>`**: the requirement was edited after the update was written. [Update the file](#when-the-spec-changed-after-you-wrote-the-update).
- **`does not fit the spec`**: the update can't apply as written. For example, the spec already has a different requirement with that name.

The `read from` line names the checkout the results came from: its revision, its branch, and whether it has uncommitted changes. OpenSpec never pulls, so pull the store first when you want the latest.

Status reports what that checkout says. It doesn't know whether anyone reviewed or merged the update.

**`not compared`** replaces the results in three cases:

- **The store isn't on this machine.** Nothing else changes: validate passes with a warning and archive works.
- **The revision isn't in your checkout.** The checkout is a shallow clone, or the name now points at a different repository.
- **The spec file is gone.** The owners moved or removed it.

### Hand it to the spec's owners

Your pull request is the proposal. The spec's owners read the file in it and edit their spec in their own repo, by hand or with an agent:

1. **Fetch your branch or pull request.**
2. **Check what changed since.** The file's first line names a revision of their repo, so `git diff <revision> HEAD -- openspec/specs/auth/spec.md` shows every edit made after the update was written.
3. **Edit the spec** on a branch, taking all of the update, part of it, or a reworded version.
4. **Name the source** in the commit or pull request: your repo, the change name, and the commit. Say what was left out.
5. **Open a pull request** in their repo, as for any spec edit.

With an agent, they ask for the same thing in one line:

```text
Review the proposed spec updates in <pull request or branch> and update our spec with what should go in.
```

The owners can also take the update up as a change of their own, when it needs its own decisions or tasks. They copy the file to `specs/<capability>/spec.md` in a new change and keep its first line. `openspec archive` then refuses to apply it if the requirement changed after the revision on that line. They review it against the current spec, set the first line to the current revision, and archive again.

### When the spec changed after you wrote the update

Another update can land in the same requirement while yours is in flight. Status then shows:

```yaml
Proposed updates to specs another root owns:
  auth in team-plans (written against 6683cb5)
    read from your checkout of team-plans at 2f5f074, branch main
    ~ Session expiry: changed in the spec since 6683cb5
    also changed since 6683cb5: Enterprise SSO login (added)
```

`openspec instructions apply` says the same thing before your agent implements.

1. **Read what changed.** Status prints the `git diff` command. The `also changed` line lists other requirements that were edited, added, or removed since your revision.
2. **Update your file** so it keeps what changed since.
3. **Replace the file's first line** with the one status prints. It names the revision you just read.

Updates to different requirements of the same spec need none of this.

### Archive, and what stays open

Archive your change when the work is done. You don't wait for the spec's owners.

`openspec archive` applies the deltas under `specs/` and leaves `spec-updates/` alone. The files move to the archive folder with the rest of the change.

`openspec list` then shows every proposed update the owning spec doesn't contain yet, from active and archived changes. Each entry names the requirements still open and the file that proposes them:

```yaml
Still proposed to specs another root owns. Those specs do not say this, and nothing in this repo applies it:
  auth in team-plans: Enterprise SSO login
    archive/2026-12-03-add-sso/spec-updates/team-plans/auth/spec.md
```

The line goes away when the store's spec says the same thing as your file. That happens two ways:

- **The owners took it.** Pull the store.
- **The owners declined it, or took a different version.** Change your code to match what they decided, then delete the requirement from your file or delete the file. Git keeps what it said.

### Reference another `openspec/` folder by path

In a monorepo, or with a sibling checkout, a reference can point at a folder instead of a registered store:

```yaml
# apps/web/openspec/config.yaml
references:
  - id: platform
    path: ../../packages/platform
```

`path` is relative to the folder that contains this `openspec/` folder. It needs no `openspec store register`. Proposed updates for it go in `spec-updates/platform/<capability>/spec.md`.

When you can write to that folder yourself, you can also edit its spec in the same pull request. Status then reports the update as `in the spec`.

## Beta limits

- **The shape may change**: command names, flags, and file formats can change between releases. Re-read this page after upgrading.
- **No sync, by design**: OpenSpec never clones, pulls, or pushes. A stale checkout shows stale specs until you pull, and references are read from whatever is on disk.
- **One checkout per store name**: registering a second folder under a name that's already registered fails, with a hint to run `openspec store unregister` first.
