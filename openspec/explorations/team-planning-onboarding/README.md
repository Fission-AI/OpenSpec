# Make team planning locations easy to set up and understand

Exploration for [#2357](https://github.com/Fission-AI/OpenSpec/issues/2357), following [#2366](https://github.com/Fission-AI/OpenSpec/pull/2366)–[#2369](https://github.com/Fission-AI/OpenSpec/pull/2369). This is a draft product direction, not a commitment to new commands or configuration.

## What should joining a team feel like?

A developer clones their team's application, opens it in a coding tool or OpenSpec Desktop, and starts working. If the team keeps planning in other repositories, OpenSpec should help the developer connect those locations. They shouldn't have to learn about stores, remember paths, or ask a teammate which folders to register.

Once everything is connected, it should stay out of the way. When someone wants to understand or change the setup, the relationships and local paths should be easy to inspect.

This should work just as well for a solo developer with one repository. That developer shouldn't encounter any extra setup.

## Example: joining a team

A team has three repositories:

- `payments-app`: application code and its own proposed changes.
- `platform`: shared API specifications.
- `security`: shared security specifications.

The application declares which shared specs it uses. The team commits that configuration once.

```yaml
# payments-app/openspec/config.yaml
schema: spec-driven
references:
  - id: platform
    remote: git@github.com:example/platform.git
  - id: security
    remote: git@github.com:example/security.git
```

This is existing configuration syntax. It describes the intended relationships, not where each developer cloned the repositories.

**Today:** a new developer has to discover these requirements, clone the repositories if necessary, register each with the expected ID and resolve any mismatches. The CLI can report missing registrations, but the setup is still a series of manual steps.

**Desired experience:**

1. Open the application or ask the agent to start working with OpenSpec.
2. OpenSpec recognizes that platform and security are relevant. Platform is already connected. Security is not.
3. If a suitable local checkout can be identified, offer to connect it. Otherwise offer to choose an existing folder or clone from the declared remote, subject to permissions.
4. Show what's missing and let the developer resolve the remaining locations together. Reuse their existing checkouts; don't create duplicate clones unnecessarily.
5. Continue working. A fresh chat or a different tool uses the same local connections.

The user should only need to make a decision when there is genuine ambiguity, missing access, or an operation that needs their permission. Reading a project's configuration is not permission to clone arbitrary repositories or write to them.

## What teams might have

| Setup | What should happen |
| --- | --- |
| One repository with local specs and changes | Works as before. No connections or extra prompts. |
| Local planning with shared specs elsewhere | Use local planning for writes; make the relevant external specs available as context. |
| Central planning repository used by several code repositories | Resolve each project's declared planning destination using the same locally connected checkout, unless the user chooses another. |
| Several repositories or monorepo packages, each with planning files | Make the relevant roots discoverable; distinguish available locations from those relevant to this project. |
| Personal experiments or temporary worktrees | Allow explicitly selected locations without forcing registration or team configuration changes. |

The central-planning case already uses a scalar `store: team-plans` in a config-only project. Unlike a structured reference, that declaration does not itself carry a clone URL. Explore how a fresh machine learns the expected repository and identity without adding a parallel configuration system.

## One shared model, different local paths

| Information | Who owns it? | Where it lives today |
| --- | --- | --- |
| Where this project keeps its planning work | Team | `openspec/config.yaml` (`store:` when externalized) |
| Which other specifications are relevant | Team | `openspec/config.yaml` (`references:`) |
| A store's canonical identity, if explicitly established | Team | Optional `.openspec-store/store.yaml` |
| Where those repositories are checked out | Developer | Local OpenSpec store registry |

The name `platform` can resolve to `/Users/alex/repos/platform` on one machine and `/home/sam/work/platform` on another. Neither path belongs in shared Git configuration.

Registration alone only means OpenSpec remembers a location. It does not imply relevance to every project, permission to edit, or that a checkout is up to date. A metadata-free alias is not proof of repository identity.

Use existing declarations and registration as the starting point. Investigate how to match a declared identity and remote to a local checkout, including SSH/HTTPS equivalents and forks. Never silently rebind an existing ID, choose between competing checkouts, or treat an unexpected repository as the intended one. A moved checkout should be repairable without changing team configuration.

## Desktop: make the setup visible and editable

The Desktop app should expose the same information as the CLI, without requiring users to understand registry files. The following is an illustrative view when opening payments-app, not a prescribed layout.

```text
payments-app
Planning: In this repository

Related specifications
  Platform           Connected      ~/repos/platform
  Security           Not connected  [Connect]

Other available locations
  Personal sandbox   Connected      ~/scratch/sandbox

[Add location]   [Manage connections]
```

Selecting a location should answer three questions: What is it used for? Where does it live? Is there anything I need to fix?

For a missing connection, show the expected repository and offer to choose a folder or clone it. For a moved location, offer to locate it again. For an inaccessible location, explain the access problem rather than asking the user to re-register blindly.

Make the difference between local connection changes and team configuration changes clear:

- Connect, relocate or forget a local location without changing tracked files or deleting the checkout.
- Add or remove a shared relationship as a visible edit to the project's configuration, reviewable through Git.
- Show the effective planning destination and relevant context when selecting a repository or starting a chat. Don't prevent a healthy planning repository from also being opened as a repository in its own right.

Use plain language like "Planning files", "Related specifications", and "Connected locations" where possible; keep technical details available on demand. Avoid a mandatory setup wizard or a separate store-only workspace. CLI/agent changes and Desktop changes should see the same state and diagnostics, not maintain competing registries.

## What to explore before implementation

- Can existing configuration express the expected identity of every required planning location, including a central planning destination? How does this compose with shared configuration work in #2375 without coupling live planning checkouts to versioned workflow imports?
- What is the smallest explicit way to resolve several missing connections at once? Can existing init, doctor, discovery and registration commands provide it? Prefer existing primitives over another setup command.
- How can we find likely existing checkouts using known locations, with bounded and permission-aware discovery? What should happen when no checkout or several candidates exist?
- Which CLI results and diagnostics does Desktop need to present and repair the same setup? Use the discovery work in #2368 as a starting point. Test how old CLI versions are handled.

Do not introduce organization accounts, cloud sync, a new registry or automatic Git lifecycle management just to solve onboarding. Do not assume every team wants one fixed planning destination or that connecting locations solves isolation of concurrent edits.

## Evidence we need

- From a fresh machine with only the application cloned, a developer can identify and connect the required locations without hand-editing a registry or asking a teammate for a machine-specific path.
- From a machine with existing checkouts in different directories, the developer can reuse them. Wrong remotes, ambiguous candidates, stale paths and missing permissions are visible and recoverable.
- Existing single-repository projects require no additional setup. Already-connected users are not repeatedly prompted.
- A connection made from Desktop is usable immediately by the CLI and a fresh agent session, and vice versa. Forgetting a connection never deletes planning files.
- A user can see and change shared relationships and local connections, with a clear distinction between the two. Referenced specs remain context, not implicit write targets.
- Test the experience with a real multi-repository team, including a developer new to the setup, and across at least two machines. Prototype the Desktop flow against the same CLI behavior.

## Related work

- [#2357: planning across agent sessions and workspaces](https://github.com/Fission-AI/OpenSpec/issues/2357)
- [#2366–#2369: addressing, registration, discovery and agent guidance](https://github.com/Fission-AI/OpenSpec/pull/2366)
- [#2011: split local planning libraries](https://github.com/Fission-AI/OpenSpec/issues/2011)
- [#2375: share reusable OpenSpec configurations](https://github.com/Fission-AI/OpenSpec/issues/2375)
- [Desktop #153: stores can't be chosen for a chat](https://github.com/Fission-AI/openspec-desktop/issues/153)
- [Desktop #41: shareable setup configuration](https://github.com/Fission-AI/openspec-desktop/issues/41)
