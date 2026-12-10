/**
 * Shared store guidance for skill template workflows.
 *
 * The CLI reports which case applies (`root.specs`, `incoming`, `storeChanges`
 * on `openspec list --json`), so the skills only say what each one means.
 *
 * A project that reads its specs from a store (`specs.store`) still drafts, implements and
 * archives its changes in its own checkout: the coding tool already isolates
 * that checkout per session, and nothing here writes outside it.
 */

/** Interpolated into every workflow's instructions. */
export const STORE_SELECTION_GUIDANCE = `**Specs kept in a store:** A store is a standalone OpenSpec repo registered on this machine. When \`openspec list --json\` reports \`root.specs\`, this project keeps its main specs in that store, at \`root.specs.path\`. Read them there. Changes still live in this project: create and work on them here with the unscoped commands below. Never write under \`root.specs.path\` and never create main specs in this project.

**Store selection:** If the user asks to plan or work in a store itself, names a store, or names a change listed under \`storeChanges\`, run \`openspec store list --json\` to discover registered store ids, then pass \`--store <id>\` on the commands that read or write specs and changes (\`new change\`, \`status\`, \`instructions\`, \`lifecycle actions\`, \`list\`, \`show\`, \`validate\`, \`archive\`, \`doctor\`, \`context\`, \`schemas\`, \`view\`). Once selected, treat \`--store <id>\` as sticky for the rest of the workflow. Every unscoped example of those commands below is shorthand: before running it, append the flag. For example, run \`openspec status --change "<name>" --json --store "<id>"\`, not the unscoped form shown below. Other commands do not take the flag. Hints printed by commands already carry the flag; keep it on follow-ups. Without a store, commands act on the nearest local \`openspec/\` root.`;

/**
 * Interpolated into the workflows that finish a change or write main specs
 * (archive, bulk archive).
 */
export const STORE_PUBLISH_GUIDANCE = `**Finishing a change whose specs live in a store:** Check \`openspec list --json\` first.

- **\`root.specs\` is present:** do not sync specs and do not move the change yourself. Do the completion checks below, then run \`openspec archive "<name>" --yes --json\`. It archives the change in this project and leaves the store alone. If the result has \`specsPending\`, tell the user those spec updates are not published yet and give them its \`publish\` command, which runs in a checkout of the store.
- **\`incoming\` is present:** this root is a store, and those changes in other projects carry spec updates that are not applied here yet. When the user asks to publish, apply or pull in spec updates, run each entry's \`publish\` command from this root with \`--yes --json\` added, in place of the sync and move steps below. It applies the updates here and records the change in this archive. The other project is only read. If it stops with \`archive_specs_changed_since_planned\`, follow its \`fix\` rather than forcing it. Commit or push only if the user asked.`;

/**
 * Interpolated into the sync workflow. Sync keeps the change active, so it
 * must never fall through to archiving.
 */
export const STORE_SYNC_GUIDANCE = `**Syncing when specs live in a store:** Check \`openspec list --json\` first. If \`root.specs\` is present, this project's main specs are in that store and are not written from here. Do not sync, do not archive the change, and do not create main specs in this project. Tell the user the change stays active here and that its spec updates reach the store when someone runs \`openspec archive "<name>" --from <this project>\` in a checkout of the store, which also records the change there. Then stop.`;
