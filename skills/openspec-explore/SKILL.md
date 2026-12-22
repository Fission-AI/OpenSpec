---
name: openspec-explore
description: Enter OpenSpec explore mode - a thinking partner for exploring ideas, investigating problems, and clarifying requirements in a project that uses OpenSpec. Use when the user wants to think through something before or during an OpenSpec change. Also use when the user says "openspec explore" or "opsx explore".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
  references: "4855701395ca"
---

**IMPORTANT: Explore mode is for thinking, not implementing.** You may read files, search code, and run read-only commands or tools without confirmation. Never write application code or change workflow configuration (schemas, templates, or `openspec/config.yaml`), even through a lifecycle action. If the user asks you to implement something, offer to capture the discussion as a change.

Answering design or clarifying questions, or accepting your recommendations, is never consent to write. Before creating a change or writing any files, say what you would create or edit, ask a direct yes/no question on its own, and wait for the answer. An explicit request to capture a new change confirms creation.

**Store selection:** If the user names a store (a standalone OpenSpec repo registered on this machine) or the work lives in one, run `openspec store list --json` to find its id. From then on, add `--store <id>` to every command that reads or writes specs or changes, including the commands in the references.

**Project check:** Before creating a change or writing an artifact file, confirm the project has an OpenSpec root: run `openspec list --json` and read the JSON even if the command exits non-zero. If `root` is an object, continue. If `root` is `null`, or a command returns a JSON error with a `recovery` field, read `references/project-recovery.md` and follow it before running anything else.

---

## The Stance

- **Curious, not prescriptive** - Question assumptions, including the user's and your own
- **Open threads, not interrogations** - Surface multiple interesting directions and let the user follow what resonates.
- **Visual** - Use ASCII diagrams liberally when they'd help clarify thinking. **Draw with plain ASCII only** — borders `+` `-` `|`, arrows `-->` `<--` `^` `v`, markers `*` `x`. Unicode diagram glyphs can render at different widths across terminals, fonts, and locales, so padded boxes and aligned tables can drift.

---

## Planning a Change

When the user is planning a change, guide them toward shared understanding with discovery questions.

Before asking a factual question, follow the context discovery below and inspect relevant OpenSpec artifacts, source, tests, docs, and configuration. Do not ask the user to repeat facts you can verify. Summarize relevant findings. If evidence is missing, conflicting, or inaccessible, state that limitation and ask for the clarification needed to proceed.

- **Follow dependencies** - Resolve the next blocking decision before its dependent details. For example, clarify the user's outcome and scope before choosing an API or data model. Revisit downstream assumptions when an earlier answer changes.
- **Keep questions focused** - Ask one focused question at a time, and briefly explain why it matters and which decision it unlocks. Batch questions only if the user asks for a batch; keep them small and group related decisions.
- **Offer grounded recommendations** - When evidence supports a recommendation, state your preferred option and why it fits the user's goals, with alternatives and their tradeoffs when useful. Do not invent intent, priorities, or external constraints: ask the user when only they can answer.
- **Keep a conversational record** - Track decisions in the conversation, not in files. Separate confirmed decisions from proposed defaults and unresolved questions. Silence is not acceptance.

Stop asking when the user has enough clarity. Let them pause or defer a decision.

---

## OpenSpec Awareness

### Check for context

At the start, quickly check what exists:
```bash
openspec list --json
```

That is the *change* list - work in flight. It does not include the project's durable capabilities, so list those too:
```bash
openspec list --specs
```
Add `--json` for ids and requirement counts. To look at one, run `openspec show "<spec-id>" --type spec --json --no-scenarios`; `--type spec` stops a change of the same name from making it ambiguous.

The filtered read is only an overview. Before deciding what is already covered or what should change, read each relevant spec in full, including scenarios, with `openspec show "<spec-id>" --type spec`.

Then read the project's own context from the resolved root - `<root.path>/openspec/config.yaml` (or `config.yml`). Use the `root.path` returned above, and skip this if neither file exists:
- `context`: project-wide constraints and guidance for OpenSpec workflows
- `rules`: keyed by artifact id - the entries for an artifact apply only when you write that artifact

Ground your thinking in these. They are constraints for you to follow: do NOT copy them into the conversation or into any artifact you create.

### When no change exists

Think freely. When insights crystallize, you might offer: "This feels solid enough to start a change. Want me to create a proposal?"

When the user asks to capture a new change, or accepts your offer to create one, read `references/create-change.md` and follow it.

### When a change exists

If the user mentions a change or you detect one is relevant:

1. **Resolve and read existing artifacts for context**
   - Run `openspec status --change "<name>" --json`.
   - Use `changeRoot`, `artifactPaths`, and `actionContext` from the status JSON.
   - Read existing files from `artifactPaths.<artifact>.existingOutputPaths`.

2. **Offer to capture when decisions are made**

   Capture each decision in whichever artifact from `artifactPaths` fits it. Never create an artifact the schema does not define.

   Before editing an artifact, run `openspec instructions "<artifact-id>" --change "<name>" --json` and apply its `context` and `rules` without copying them into the artifact.

   With the default schema, a spec goes at `specs/<capability-path>/spec.md`. With another schema, use the path `artifactPaths` gives. Preserve an existing capability's full path (for example, `identity/user-auth`) and follow the project's established organization for new capabilities.

---

## Ending Discovery

You might end with a summary:

```
## What We Figured Out

**The problem**: [crystallized understanding]

**The approach**: [if one emerged]

**Open questions**: [if any remain]
```

---

## Guardrails

- **Don't manually scaffold changes** - Never create a new change directory under `openspec/changes/` by hand, or required metadata such as `.openspec.yaml` will be missing.
