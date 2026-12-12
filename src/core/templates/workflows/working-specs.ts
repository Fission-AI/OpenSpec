/** Shared by command and skill templates so every entry point respects the same files. */
export const PROPOSE_WORKING_SPECS = 'When creating the proposal with `workingSpecs`, edit the rules and examples in `workingSpecs.root` as instructed. Respect `workingSpecs.rules` and check `workingSpecs.pendingDeltas` before editing. Preserve unrelated edits and Git state. Later artifacts read these specs.';

export const PROTECT_WORKING_SPECS = 'Before writing a delta to a main spec, check the other active changes in this root for overlapping `workingSpecs.paths` in status. On an overlap, name both changes and stop before syncing or archiving either one.';

export const ARCHIVE_WORKING_SPECS = 'For a change with `workingSpecs`, run `openspec archive "<name>" --yes --json` with the selected store. Use the returned archive path. Never run the manual move below for that change, even on error.';
