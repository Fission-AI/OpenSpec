## 1. Config

- [x] 1.1 Parse `store:` as an id or a strict `{ id, checkout }` map in the pointer read
- [x] 1.2 Accept the map in the resilient project config reader and schema
- [x] 1.3 Report a bad map as `invalid_store_pointer` with its own wording in resolver, init, doctor, and `store register`

## 2. Binding

- [x] 2.1 Binding file read, atomic write, and removal under `openspec/.local/` with a self-ignoring `.gitignore`
- [x] 2.2 `openspec store bind <path>` with every refusal in the spec and no partial state on failure
- [x] 2.3 `openspec store unbind` that never touches the checkout
- [x] 2.4 Register both commands in the CLI and shell completions

## 3. Resolution

- [x] 3.1 Resolve a dedicated project to its bound checkout with `root.binding` in output
- [x] 3.2 `store_checkout_unbound` with the `fix` and `store` facts
- [x] 3.3 `store_checkout_binding_invalid` for every broken state, including a bound registered checkout
- [x] 3.4 `store_checkout_project_mismatch` for nested Git checkouts, in the resolver and in bind and unbind
- [x] 3.5 `--store <id>`: enclosing checkout, then binding, then registry
- [x] 3.6 `openspec init` installs integrations in an unbound dedicated project

## 4. Doctor, skills, docs

- [x] 4.1 `openspec doctor` shows the bound path and binding file, human and JSON
- [x] 4.2 Add the `store_checkout_` rule to the shared project check and make the propose context step defer to it
- [x] 4.3 Regenerate `skills/` and the parity hashes
- [x] 4.4 User docs: setup, setup-script option, older CLIs, checkout inside the project, submodules, CLI and config reference, troubleshooting
- [x] 4.5 Changeset

## 5. Verification

- [x] 5.1 One test per statement in the issue's "Required behavior"
- [x] 5.2 Real-Git tests: worktrees made outside OpenSpec, separate clones, branch switching, a nested worktree, a moved checkout, a copied project directory
- [x] 5.3 Edge cases: paths with spaces, symlinks, a relative bind path, `config.yml`, a monorepo subfolder project, every command that accepts `--store`
- [x] 5.4 Hand run with the built CLI: two worktrees and one clone each propose, apply, and archive, registered and unregistered
- [x] 5.5 Confirm plain `store: <id>` projects behave as on main
- [x] 5.6 Headless agent runs in a fresh unbound worktree for propose, explore, apply, and archive, sandboxed and unsandboxed
- [x] 5.7 Full test suite, lint, and build
- [ ] 5.8 Windows CI passes (path handling). Not run locally: it runs on the pull request
