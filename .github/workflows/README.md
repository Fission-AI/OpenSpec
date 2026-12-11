# GitHub Workflows

## What runs when

| Event | Workflow | What it does |
| --- | --- | --- |
| Pull request | `ci.yml` | Tests on Linux, macOS and Windows, lint, upgrade tests, Nix build |
| Pull request | `binaries.yml` | Builds the 8 standalone binaries and tests each on its own OS and CPU |
| Pull request | `security.yml` | Dependency review and audit |
| Merge queue | `ci.yml` | The same checks, unless a pull request run already passed on the same files |
| Push to `main` | `release-prepare.yml` | Updates the Version Packages pull request, or publishes when that pull request merges |
| Release published | `binaries.yml` | Builds, tests and attaches the binaries to the release |
| Daily | `ci.yml` | Everything, on `main` |
| Weekly | `security.yml` | Audit |

## How much of CI a change runs

`scripts/ci/classify-changes.mjs` sorts every pull request and merge queue entry into one of three kinds. Anything it does not recognize is code.

| Kind | Changed files | `ci.yml` runs | `binaries.yml` runs |
| --- | --- | --- | --- |
| docs | Only `docs/`, `docs-lab/`, `website/`, `assets/` or root `*.md` | The tests that read the docs | Nothing |
| version | Only what `changeset version` writes: the version in `package.json`, `CHANGELOG.md`, deleted changesets | The whole test suite once, on Linux | Nothing |
| code | Anything else | Everything | Everything |

## The merge queue

A merge queue entry runs everything, with one exception. When its files are identical to the files a pull request run already passed, it passes at once. That is the usual case: one pull request, up to date with `main`.

1. The `All checks passed` job of a pull request run uploads an artifact named `ci-passed-<tree>`, where `<tree>` is the Git tree it tested.
2. In the merge queue, `scripts/ci/tree-already-passed.sh` looks for that artifact. It accepts one only from a finished, successful pull request run of `ci.yml` on a branch of this repository.

A group of several pull requests, a pull request tested against an older `main`, and a pull request from a fork all run everything.

## A release

1. Merge the Version Packages pull request.
2. `release-prepare.yml` publishes to npm, creates the GitHub Release and renames its tag to `vX.Y.Z`.
3. `binaries.yml` builds and tests the binaries, then attaches them to the release. Until `SHA256SUMS` is attached, the install scripts keep installing the previous release.

## Testing workflows locally

Run a workflow with [act](https://nektosact.com/). The `.actrc` file picks the Docker image.

```bash
act pull_request
```

```bash
act pull_request -j nix-flake-validate
```

```bash
act pull_request --dryrun
```
