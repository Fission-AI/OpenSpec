/**
 * Shared guidance for deltas that are for a spec another root owns.
 *
 * Interpolated into the workflows that read or merge delta specs, so none of
 * them merges a `specs/@<name>/` delta into the wrong root. What the owning
 * spec currently says comes from `openspec status`; this only says whose the
 * delta is.
 */
export const REFERENCED_SPEC_UPDATES_GUIDANCE = `**Deltas for specs another root owns:** A delta under \`specs/@<name>/\` proposes an update to a spec that root owns. Leave it in the change. Never merge it into this root's specs, and never edit the other root's files from here. \`openspec status --change "<name>"\` shows what that spec says now and whether it changed since the delta was written.`;

/**
 * The owning side: the change was written in another repository and this root
 * owns the spec it proposes to update. Only the sync workflow needs it.
 */
export const ADOPT_PROPOSED_UPDATE_GUIDANCE = `If the change is from another repository (a path, branch or pull request) and has deltas under \`specs/@<name>/\` for this root, adopt it as a change here first: create a change with the same name, copy its proposal, and copy each of those deltas to \`specs/<capability-path>/spec.md\`. Add a line to the proposal saying where it came from. Keep the first line of each delta: it names the revision of this repository the delta was written against. Then run \`openspec status --change "<name>"\`, which shows the requirements that changed since that revision. Say what changed and settle it with the user before you sync anything.`;

/**
 * Where a new change goes when the behavior it changes is described by a
 * referenced root's spec. Without this an agent may plan inside the store,
 * because that is where the spec lives.
 */
export const PLAN_BESIDE_CODE_GUIDANCE = `**Specs a referenced root owns:** A store or folder listed under \`references:\` in this project's \`openspec/config.yaml\` is context to read, not where the change goes. Create the change in this project even when it changes behavior one of those specs describes. \`openspec instructions\` says where its delta for that spec goes.`;
