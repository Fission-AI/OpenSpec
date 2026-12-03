# Connect a code checkout to its planning checkout

## Why

Two agents can work on different features in different Git worktrees and still write their OpenSpec changes into the same directory. On OpenSpec 2.3.0, creating `same-change` from checkout A succeeded in the machine-wide store. Checkout B then reported that the change already existed. Both intended planning checkouts were empty. A user reported the same redirection when an agent ran a suggested command from inside a planning worktree. [User report](https://github.com/Fission-AI/OpenSpec/issues/1714)

## What Changes

Let a developer connect their code checkout to an existing planning checkout once. The store keeps its existing ID. Every subsequent session can find the connection from the code project.

> **Developer** · /openspec Use the planning checkout at ../planning-violet for this feature.
>
> **Agent** · Connected this code checkout to `plans` at `../planning-violet`.
>
> **Developer, next session** · Implement trim-label, then archive it.

The proposed setup command is `openspec store bind ../planning-violet`. The agent verifies the result using `openspec list --json`. From there, the usual propose, apply and archive workflows use the chosen planning files, and implementation edits go into the code checkout.

| Team setup | What the developer does |
| --- | --- |
| One shared planning checkout | Keep the existing `store: plans` declaration and machine registration. |
| Same layout in every workspace | Commit a relative path once. Cloning the code and planning repos into that layout completes setup. |
| Each agent gets a different checkout | Commit a required-binding declaration. Connect each new worktree once. An unconnected worktree stops and names the command that will fix it. |

**Recommendation.** Ship location resolution, native setup and agent guidance together. Keep one path map per owning project. Save machine-specific paths in a checkout-local directory that ignores its own generated files. A copied map reports its original owner. An explicit repair installs only the intended connection.

## What changed our recommendation

- Claude Code actually copied an ignored map into a new worktree. Its owner marker caught the mistake. A first repair left an untracked backup, which led us to add a native repair that checks the previous owner.
- One fresh agent repeated `--store` on 14 calls with the existing workflow guidance. With revised guidance and CLI hints, another completed the same setup and proposal with zero store flags. Both used one bind operation.
- Two real, concurrent workflows archived different canonical specs under the same change ID. A separate ten-worktree run created and resumed that ID in ten different directories. The registry and registered checkouts retained their original contents.

## Impact

This is a proposal PR. Its executable prototype lives with the investigation. The shipping work touches store lookup, discovery, references, project config, CLI hints and generated skills. Existing CLI versions can bypass the new policy with an explicit `--store` flag. Teams adopting required bindings need a compatible CLI in every writing environment.

[User experience and technical design](design.md) · [Evidence and runnable walkthrough](research.md) · [Behavior contract](specs/store-checkout-binding/spec.md) · [Implementation plan](tasks.md) · [Issue #2336](https://github.com/Fission-AI/OpenSpec/issues/2336)
