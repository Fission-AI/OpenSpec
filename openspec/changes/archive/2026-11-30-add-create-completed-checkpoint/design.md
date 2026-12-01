## Decisions

Use successful `openspec new change` as the boundary. At this point the new folder and `.openspec.yaml` exist. The schema determines which artifacts can be written next. New may stop, Propose and Fast-forward may plan, and Onboard continues the tutorial. During a confirmed capture, Explore handles Create actions in their configured modes and writes only the requested planning artifacts.

Deliver both checkpoints on the same root-scoped `openspec instructions create` read. Handle the project's actions in trigger order using their configured modes. A change-scoped artifact named `create` still resolves through the schema. Raw CLI operations and read-only exploration remain independent of agent actions.

Two agents can request the same name in the same root. Only the caller that creates the directory can report success and reach completion. If a tracker write fails after creation, keep the scaffold and check what succeeded before retrying the action.

Onboard hands implementation to Apply, which already handles resuming, pauses and completion for tracked and untracked schemas. Its final handoff to Archive and the removal of the router's CLI fallbacks are covered by [#2328](https://github.com/Fission-AI/OpenSpec/pull/2328). A missing workflow can be enabled in the profile.

Bulk Archive runs before actions only for confirmed changes after its read-only checks. Single Archive uses the same boundary, so cancelling at the sync choice or finding a target collision during preflight skips actions. Verify reads Apply instructions for context and performs no implementation.

Completing a plan is a separate product decision. Neither the first artifact nor a schema's `applyRequires` set necessarily covers all the planning artifacts.
