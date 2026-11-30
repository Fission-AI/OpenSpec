## 1. Router

- [x] 1.1 Remove `without-skills.md` from the router template and replace the fallback with the missing-skill rule
- [x] 1.2 Stop a multi-step request at the first step whose skill is missing

## 2. Onboarding

- [x] 2.1 Archive through the archive workflow in Phase 10
- [x] 2.2 Handle a change that isn't archived (unavailable, stopped, declined) and keep the recap accurate

## 3. Generated output, tests, docs

- [x] 3.1 Regenerate `skills/` and the parity hashes
- [x] 3.2 Router install tests cover removing a retired reference on update (project and global)
- [x] 3.3 Update the archive-invocation parity guards now that no template runs `openspec archive`
- [x] 3.4 Update the router description in `docs-lab/start/quickstart.md` and `docs-lab/reference/skills.md`
- [x] 3.5 Verify upgrades from 2.2.0 remove `without-skills.md` for project and global installs
- [x] 3.6 Use a quickstart example that works on the default profile
- [x] 3.7 Exercise complete journeys with real coding agents (onboarding, multi-step, recovery)
