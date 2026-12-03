## 1. Resolve the store checkout

- [x] 1.1 Parse the mapping form of `store:` and `path` on `references:` entries. Reject unknown keys and empty paths as a malformed pointer.
- [x] 1.2 Resolve a store id by declared path, then enclosing checkout, then registry, for `--store`, the pointer and the default store. Cover nested directories, absolute paths, paths with spaces and symlinks.
- [x] 1.3 Fail with `store_checkout_missing` and a fix that matches the project branch, reuses a free branch, renames around a branch in use, detaches for a detached project, and clones when only a remote is known.
- [x] 1.4 Resolve references with a `path` against the resolved root, without the registry.

## 2. Report it

- [x] 2.1 Add `store_location` to the JSON root block for project and enclosing sources.
- [x] 2.2 Show `Found by` in `openspec doctor`, warn on a copy the enclosing repository does not ignore, and show project copies in `openspec store list`.

## 3. Guide agents and people

- [x] 3.1 Teach the shared workflow guard to run the fix, add the recipe to the router's answers reference, and regenerate distributed skills and parity hashes.
- [x] 3.2 Document the per-worktree setup in the stores guide and the `store` key in the configuration reference. Add the changeset.

## 4. Verify

- [x] 4.1 Run strict change validation, build, typecheck, lint and the test suite. Run the two-worktree journey against the built CLI.
