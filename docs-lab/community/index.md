# Community

> Discover workflows and tools built by the OpenSpec community.

These schemas and projects are independently maintained and are not endorsed by OpenSpec. See each repository for setup and support.

## Custom schema examples

Try a schema by following its repository's installation instructions. See [Schemas](../customize/schemas.md) to learn how to create and share your own.

| Schema | What it adds |
|---|---|
| [intent-driven](https://github.com/intent-driven-dev/openspec-schemas/tree/main/openspec/schemas/intent-driven) | Captures change intent and records architectural decisions as ADRs. |
| [nanopm](https://github.com/nmrtn/nanopm/tree/main/openspec-schema) | Feeds product audits, strategy, and PRDs into OpenSpec proposals, designs, and tasks. |
| [epic-driven](https://github.com/IvanFeric/openspec-epic-driven/tree/main/openspec/schemas/epic-driven) | Splits epics into child stories and tracks progress across them. |
| [superpowers-bridge](https://github.com/JiangWay/openspec-schemas/tree/main/superpowers-bridge) | Connects OpenSpec planning artifacts to Superpowers execution skills. |
| [anvil](https://github.com/jikkujoyce/openspec-schemas/tree/main/schemas/anvil) | Adds adversarial review and maps spec scenarios to tests, tracking whether they pass. |
| [egm](https://github.com/lutfi-zain/openspec-schema-egm) | Uses multiple rounds of adversarial review before implementation. |
| [e2e-runbooks](https://github.com/Lukk17/openspec-schemas/tree/master/openspec/schemas/e2e-runbooks) | Defines repeatable end-to-end test runbooks and records each run. |
| [ml-research](https://github.com/idealo/openspec-schemas/tree/main/openspec/schemas/ml-research) | Structures machine learning experiments around evaluation criteria and recorded findings. |
| [secure-by-design](https://github.com/imsatinath/openspec-secure-by-design/tree/main/secure-by-design) | Extends the default workflow with threat modeling, security planning, and vulnerability checks based on the risk of each change. |
| [code-migration](https://github.com/ryukirin/openspec-code-migration/tree/main/skills/migration-setup/schema/code-migration) | Helps migrate legacy systems to a new language or stack while preserving existing behavior. |
| [specwright](https://github.com/sh1ny/specwright/tree/main/schemas/specwright) | Adapts the depth of design and review to the complexity of a change, with tests mapped to requirements. |
| [ks-gated](https://github.com/MiLoe255/ks-kompass/tree/main/schemas/ks-gated) | Requires each change to be classified by criticality and AI delegation level before tasks, and has the agent ask a person to confirm before implementing. |
| [spec-driven-with-beads](https://github.com/mehmood-baryalai/openspec-schemas/tree/main/openspec/schemas/spec-driven-with-beads) | Tracks tasks in Beads (`bd`) and works through them in dependency order, checks spec scenarios before the change is closed, and saves lessons for later sessions. |

## Community projects

| Project | What it adds |
|---|---|
| [OpenSpec Workbench](https://github.com/VeryComplexAndLongName/OpenSpec-UI) | Desktop and web UI for running and supervising agents on OpenSpec changes. |
| [openspec-guard](https://github.com/guillaume-flambard/spec-guard) | CLI and GitHub Action that reports which OpenSpec scenarios are covered by Vitest or Jest tests. |
| [rightcommit](https://github.com/rightcommit/rightcommit/blob/main/ADD-OPENSPEC.md) | Run OpenSpec workflows with Claude Code, Codex, or Pi in a self-hosted tool, with optional proposal review. |
| [opsx-board](https://github.com/uzi0espil/opsx-board) | Claude Code dashboard for tracking change progress, token usage, pull requests, and next steps. |
| [SpecTater](https://github.com/morhaf-ko/spectater) | Review OpenSpec artifacts in your browser and send feedback directly to your coding agent. |
| [herdr-openspec](https://github.com/optioni/herdr-openspec) | Terminal dashboard for browsing OpenSpec changes, artifacts, and task progress alongside your agents. |
| [openspec-steward](https://github.com/codecicada/openspec-steward) | Claude Code plugin that automates change workflows and uses CI to detect missing scenarios and spec drift. |
| [living-architecture](https://github.com/MotleyAI/living-architecture) | Claude Code plugin and CLI for planning changes with OpenSpec and checking code against a LikeC4 architecture model. |
| [spec-ctx](https://github.com/sonqh/spec-ctx) | CLI that assigns stable IDs to requirements and scenarios and gives agents the relevant specs for each task. |
| [harness-sample](https://github.com/ccalabro/harness-sample) | Example Python project demonstrating how agents can collaborate while leaving spec approval to humans. |
| [Six Pillars](https://github.com/akatzmann/six-pillars) | Drop-in repo template that keeps OpenSpec specs, Beads task graphs, and a project wiki on main while running changes test-first in isolated git worktrees. |
| [converging-review](https://github.com/cppmyjob/converging-review) | Claude Code plugin that reviews a change against the code before implementation, fixes what it finds in the same files, and repeats until a round finds nothing to fix. |
| [fix-bug](https://github.com/ByAxe/ai-engineering-skills/tree/main/skills/fix-bug) | Helps you turn a bug report into an OpenSpec change and write tests for what should change and what should stay the same. |
| [OpenSpec Explorer](https://github.com/marfago-labs/openspec-explorer) | Browse, check and edit an OpenSpec folder in the browser, and see which tests and code mention each requirement ID. |

## Add a schema or project

Built something with OpenSpec? We'd love to see it.

To be listed, your schema or project must have a public repository, an open-source license, and documented OpenSpec usage. It must work without a proprietary hosted service; optional hosted offerings are fine.

[Open an issue](https://github.com/Fission-AI/OpenSpec/issues/new/choose) with the name, repository link, license, and one sentence describing what users can do with it. Keep it factual and avoid promotional claims, referral links, and tracking links.

Use the same process to update or remove a listing.
