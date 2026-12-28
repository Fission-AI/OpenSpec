# Checking a RENAMED requirement

For each RENAMED entry (`FROM:`/`TO:`), the name changes but the behavior stays, so check the TO requirement for that unchanged behavior:

- Do not report the FROM name as missing, and do not require code symbols, identifiers, or file names to be renamed.
- If the TO name also appears under MODIFIED, its behavior is checked there against the MODIFIED text; skip it here.
- Otherwise, read the baseline requirement in the main spec at `<planningHome.root>/openspec/specs/<capability-path>/spec.md`, using the same capability path as the delta spec: the requirement under the FROM name, or under the TO name only when the FROM name is absent because the main spec is already synced. Its body and scenarios are the evidence for the behavior the TO requirement keeps.
- Search codebase for that behavior and assess if it is still implemented.
- If it appears unimplemented:
  - Add CRITICAL issue: "Renamed requirement not found: <TO name>"
  - Recommendation: "Restore the behavior of <TO name> (renamed from <FROM name>); a rename must not change behavior"
- If the baseline requirement cannot be found or read, mark **Spec Coverage** as not verified for that entry with the reason. Never count an unchecked rename as passing.