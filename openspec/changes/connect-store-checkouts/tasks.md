# Implementation and release

The prototype and its replay are review evidence. The unchecked items describe production work.

## 1. Resolve store locations from the invoking project

- [ ] 1.1 Add the required declaration, one bounded owner walk and a per-invocation map snapshot. Cover config.yml, repo-local roots, explicit IDs, global defaults, absence of a map, canonical aliases and plain non-Git projects.
- [ ] 1.2 Reuse store identity and health inspection in root selection, reference indexing, doctor, context, store discovery and workflow instructions. Keep local reads usable during global registry failure. Preserve existing JSON envelopes, root selection reasons and reference warning severity.
- [ ] 1.3 Exercise nested projects, missing or unreadable mappings, duplicate keys, moved owners, mismatched identities, damaged enclosing stores and contradictory targets. Assert no fallback writes. Confirm a planning-only process cannot claim an implementation root.

## 2. Connect, replace, repair and disconnect

- [ ] 2.1 Add native bind and unbind, expected-ID checking, path provenance and actionable JSON diagnostics. Keep native edits away from tracked portable maps. Verify ignore behavior before writing the local address.
- [ ] 2.2 Lock the complete edit and use an atomic write. Cover concurrent first binds, identical no-op binds, stale replacements and copied-owner resets. Check that a confirmed copied-map reset discards every foreign entry in this copy and retains the original workspace and every planning checkout.
- [ ] 2.3 Audit setup, register, unregister and remove for shared or shadowed IDs. Keep global operations explicit when paths differ. Verify cleanup and path reuse on real worktrees, including after failed setup.

## 3. Deliver the agent experience

- [ ] 3.1 Update router setup, workflow selection and project guards in the generating templates. Regenerate bundled skills. Check CLI-generated next commands for redundant flags and explicitly selected alternatives. Update the current Stores guide and configuration reference.
- [ ] 3.2 Add the review replay’s same-ID fixtures to the maintained regression suites. Run native Windows, Linux and macOS CI, including spaces, symlink or junction aliases, drive and UNC paths where available, directory permissions and two parallel archives. Compare actual file contents in all checkouts.
- [ ] 3.3 Repeat fresh setup, resumption and broken-binding recovery with the released CLI and generated skills in Claude Code and Codex. Include a worktree launcher with file copying and a user unfamiliar with stores. Record setup questions, repeated flags, repair success and destinations of all writes.
- [ ] 3.4 Ship the three slices together behind explicit project adoption. Publish the minimum supported CLI and skill refresh steps. Verify an older explicit store flag in a disposable fixture, document mixed-version behavior and keep existing shared setups available.
