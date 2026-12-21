# AGENTS.md

## Checks

Run what CI runs, in this order:

```bash
pnpm build
pnpm test
pnpm exec tsc --noEmit
pnpm lint
```

- Rebuild after every `src/` edit before running tests. CLI tests spawn `dist/cli/index.js`, and the test setup builds only when `dist/` is missing, so a stale build passes or fails for the wrong reason.
- Run one file with `pnpm exec vitest run test/path/file.test.ts`, one case with `-t "name"`.
- If the change affects users, add a changeset file under `.changeset/` (`pnpm changeset` is interactive).
- A bug fix changes code and tests only. Leave `openspec/` alone.

## Windows, macOS, Linux

CI runs the suite on all three. Most CI-only failures are path failures.

- Build paths with `path.join()` or `path.resolve()`, in code and in test expectations. Do not hard-code `/`.
- To compare printed paths, normalize both sides with `FileSystemUtils.toPosixPath()`.
- To compare two existing paths as the same location, canonicalize both first: `FileSystemUtils.canonicalizeExistingPath()` in `src/`, `fs.realpathSync.native()` in tests. Temp dirs differ by symlink on macOS and by short names on Windows.
- When you touch path logic, add a test that would fail with backslash separators.

## CLI startup

`test/cli-e2e/startup-modules.test.ts` fails when a command definition loads more than it needs.

- Definitions (name, options, help) go in `src/cli/index.ts` or `src/cli/commands/<name>.ts`. Do not import zod, yaml, tinyglobby, ora, or another command's code there.
- The implementation goes in `src/commands/<name>.ts` or `src/core/`, loaded inside the action with `await import()`.
- When you add a command, add it to that test's list.
- Import `@inquirer/*` with dynamic `import()`. Lint rejects static imports in `src/`.

## Generated files

- `skills/` is generated from `src/core/templates/workflows/`. Do not edit it by hand.
- After changing a workflow template, run `pnpm build && pnpm generate:skills && pnpm regen:parity-hashes`, then `pnpm exec vitest run test/core/templates`. Parity tests compare `skills/` byte for byte and pin a hash per template.
- Regenerating hashes proves nothing about content. If a template test asserts specific wording, keep that guidance or update the test on purpose.
- When the CLI writes files it may later delete or update, find them through a named constant or list, not a glob or regex.
