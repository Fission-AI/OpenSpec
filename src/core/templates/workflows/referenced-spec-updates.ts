/**
 * Shared guidance for deltas aimed at a spec another root owns.
 *
 * Interpolated into the workflows that read or merge delta specs, so none of
 * them merges a `specs/@<store-id>/` delta into the wrong root. The state and
 * the next step come from `openspec status`; this only says to follow it.
 */
export const REFERENCED_SPEC_UPDATES_GUIDANCE = `**Deltas for specs another repo owns:** A delta under \`specs/@<store-id>/\` proposes an update to a spec that store owns. Never merge it into this root's specs, and never edit the store's files from here. \`openspec status --change "<name>"\` lists it under "Spec updates" with its state and the next step. If the state is \`stale\` or \`conflict\`, the owning spec changed after this change was planned: read the current spec, update the delta so it keeps what was accepted since, then run \`openspec rebase "<name>"\`. The store takes the update from its own checkout with \`openspec sync <path-to-change>\`.`;

/**
 * The owning side of the same flow: the change sits in another repository and
 * this checkout owns the specs it updates. Only the sync workflow needs it.
 */
export const SYNC_FROM_ANOTHER_REPO_GUIDANCE = `If the user gives a path to a change folder outside this repository, that change proposes updates to specs this checkout owns. Run \`openspec sync <path-to-change-folder>\` on a new branch, report what it wrote, and skip the remaining steps. Do not merge it by hand: the command checks that each update still applies to the current spec. If it refuses because an update is stale or conflicting, the change's author reconciles it in their repo first. Say so and stop.`;
