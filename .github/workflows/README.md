# GitHub Workflows

## What runs when

| Event | Workflow | What it does |
| --- | --- | --- |
| Pull request | `ci.yml` | Tests on Linux, macOS and Windows, lint, upgrade tests, Nix build |
| Pull request | `binaries.yml` | Builds the 8 standalone binaries and tests each on its own OS and CPU |
| Pull request | `security.yml` | Dependency review and audit |
| Merge queue | `ci.yml` | Checks for the combined changes, with reuse as described below |
| Push to `main` | `release-prepare.yml` | Updates the Version Packages pull request, or publishes when that pull request merges |
| Release published | `binaries.yml` | Builds, tests and attaches the binaries to the release |
| Daily | `ci.yml` | Full suite and Nix on `main` |
| Weekly | `security.yml` | Audit |

## How much of CI a change runs

`scripts/ci/classify-changes.mjs` sorts every pull request and merge queue entry into one of three kinds. Anything it does not recognize is code.

| Kind | Changed files | `ci.yml` runs | `binaries.yml` runs |
| --- | --- | --- | --- |
| docs | Only `docs/`, `docs-lab/`, `website/`, `assets/` or root `*.md` | The tests that read the docs | Nothing |
| version | A stable version increase in `package.json`, a modified `CHANGELOG.md` and one or more deleted changesets | The whole test suite once on Linux and a Nix build | Nothing |
| code | Anything else | Full suite, lint, upgrades and Nix when its inputs change | Everything |

## The merge queue

The queue classifies the combined diff against its base. It can skip repeated checks only when a successful pull request run tested the same Git tree with the same check category and Nix requirement. A code revert can recreate a tree previously tested only for docs, so the tree alone is insufficient.

1. The pull request uploads `ci-passed-<tree>-<kind>-nix-<true|false>` after the required CI jobs pass.
2. The queue looks up that exact name. It accepts only completed, successful `pull_request` runs of `ci.yml` from branches in this repository.
3. On a miss or API error, the queue runs the checks selected for the combined diff. For example, a docs-only change from a fork still runs the docs checks. Release tracking runs on every pull request and merge group, including when other checks are reused.

## A release

1. Merge the Version Packages pull request.
2. `release-prepare.yml` uses Changesets to publish to npm and create the `vX.Y.Z` tag and GitHub Release.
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
