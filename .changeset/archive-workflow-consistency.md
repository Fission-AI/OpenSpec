---
"@fission-ai/openspec": patch
---

**Archive workflow consistency**

Fixed an inconsistency where the update workflow recommended CLI archiving instead of the agent-driven archive workflow.

We're also clarifying our long-term direction: agent-driven spec reconciliation is the recommended interactive workflow, while the existing deterministic merge implementation is entering maintenance mode.

Existing CLI behavior remains unchanged. We recognize the importance of deterministic automation and CI verification and will provide a supported migration path before introducing breaking changes.

See [#2033](https://github.com/Fission-AI/OpenSpec/issues/2033) for more context.
