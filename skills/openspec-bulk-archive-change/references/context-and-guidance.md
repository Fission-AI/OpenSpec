# How to treat `context` and `operationGuidance`

A valid response may omit `context` and `operationGuidance`. Treat
`context` as a required prompt-level input across the batch: read and consider
it, and apply relevant project facts, conventions, and constraints. Treat
`operationGuidance` as optional additive advice: read and consider every
entry, and follow entries that are applicable and compatible with the built-in
batch workflow.

Keep both fields separate from conflict analysis, explicit user choices,
resolved paths, CLI checks, and command contracts. If context conflicts with one
of those controlling inputs, report the conflict and preserve the controlling
value. If guidance is inapplicable or conflicts with a controlling input, do not
follow it and explain why. Do not infer skipped prompts, replacement paths, or
flags from either field, and do not copy their text verbatim into specs, changes,
or summaries. These are prompt-level behavior contracts, not enforceable checks.