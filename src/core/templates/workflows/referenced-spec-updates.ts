/**
 * Shared guidance for a change's proposed updates to specs another root owns.
 *
 * Interpolated into the workflows that read or merge delta specs, so none of
 * them merges a file under `spec-updates/` into the wrong root. What the
 * owning spec currently says comes from `openspec status`; this only says
 * whose the file is.
 */
export const REFERENCED_SPEC_UPDATES_GUIDANCE = `**Updates proposed to specs another root owns:** A file under the change's \`spec-updates/<name>/\` folder proposes an update to a spec that root owns. Leave it in the change. Never merge it into this root's specs, and never edit the other root's files from here. \`openspec status --change "<name>"\` shows what that spec says now and whether it changed since the file was written.`;

/**
 * The owning side: the change was written in another repository and this root
 * owns the spec it proposes to update. Only the sync workflow needs it.
 */
export const TAKE_UP_PROPOSED_UPDATE_GUIDANCE = `If the change is from another repository (a path, branch or pull request) and has files under \`spec-updates/\`, take up only the ones written for this repository: the first line of each names a spec path and a revision, and \`git cat-file -e <revision>\` succeeds only where that revision exists. For each one, run \`git diff <revision> HEAD -- <spec path>\` and tell the user what changed in the spec since the update was written, before you edit anything. Then either edit the spec directly on a branch, or, when the update needs decisions or tasks of its own here, create a change and copy the file to its \`specs/<capability-path>/spec.md\` with its first line kept. Say in the commit or pull request which change it came from (repository, change name, commit), and say what you left out or altered.`;

/**
 * Where a new change goes when the behavior it changes is described by a
 * referenced root's spec. Without this an agent may plan inside the store,
 * because that is where the spec lives.
 */
export const PLAN_BESIDE_CODE_GUIDANCE = `**Specs a referenced root owns:** A store or folder listed under \`references:\` in this project's \`openspec/config.yaml\` is context to read, not where the change goes. Create the change in this project even when it changes behavior one of those specs describes. \`openspec instructions\` says how the change proposes its update to that spec.`;
