# Community

> Explore custom schemas and projects built by the OpenSpec community.

Community schemas and projects are maintained independently and are not officially maintained or endorsed by OpenSpec. Use each repository's documentation and issue tracker for setup and support.

- [Custom schema examples](#custom-schema-examples): workflows you can copy into `openspec/schemas/`.
- [Community projects](#community-projects): open-source tools, integrations, and example repositories built around OpenSpec.

## Custom schema examples

These schemas live in separate repositories with their own release cadence. Follow each repository's install instructions, or see [Schemas](../customize/schemas.md) for how schema folders work.

| Schema | What it adds |
|---|---|
| [intent-driven](https://github.com/intent-driven-dev/openspec-schemas/tree/main/openspec/schemas/intent-driven) | Records change intent and architectural decisions as immutable ADRs before implementation. |
| [nanopm](https://github.com/nmrtn/nanopm/tree/main/openspec-schema) | Feeds product audits, strategy, and PRDs into OpenSpec proposals, designs, and tasks. |
| [epic-driven](https://github.com/IvanFeric/openspec-epic-driven/tree/main/openspec/schemas/epic-driven) | Splits epics into child stories and tracks progress across them. |
| [superpowers-bridge](https://github.com/JiangWay/openspec-schemas/tree/main/superpowers-bridge) | Connects OpenSpec planning artifacts to Superpowers execution skills. |
| [anvil](https://github.com/jikkujoyce/openspec-schemas/tree/main/schemas/anvil) | Adds adversarial review, test planning, and red/green verification tracking. |
| [egm](https://github.com/lutfi-zain/openspec-schema-egm) | Adds independent multi-round review before implementation. |
| [e2e-runbooks](https://github.com/Lukk17/openspec-schemas/tree/master/openspec/schemas/e2e-runbooks) | Defines repeatable end-to-end test runbooks and records each run. |
| [ml-research](https://github.com/idealo/openspec-schemas/tree/main/openspec/schemas/ml-research) | Structures machine learning experiments around evaluation criteria and recorded findings. |

## Community projects

| Project | What it adds |
|---|---|
| [OpenSpec Workbench](https://github.com/VeryComplexAndLongName/OpenSpec-UI) | Desktop and web UI for running and supervising agents on OpenSpec changes. |
| [openspec-guard](https://github.com/guillaume-flambard/spec-guard) | CLI and GitHub Action that reports which OpenSpec scenarios are covered by Vitest or Jest tests. |
| [rightcommit](https://github.com/rightcommit/rightcommit) | Self-hosted orchestrator that runs OpenSpec workflows across coding agents, with optional proposal review. |

## Add a schema or project

[Open an issue](https://github.com/Fission-AI/OpenSpec/issues/new/choose) with the name, public source repository URL, open-source license, and a one-line description of what users can do with it.

- Must have a public repository, an open-source license, and a documented OpenSpec integration or example.
- Must work without requiring a proprietary hosted service (optional hosted offerings are fine).
- Describe what users can do with it; leave out promotional claims, referral links, and tracking links.

Use the same issue process to update or remove a listing.
