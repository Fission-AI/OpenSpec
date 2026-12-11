#!/usr/bin/env bash
# Tells the merge queue whether a pull request run of CI already passed on
# exactly these files.
#
#   bash scripts/ci/tree-already-passed.sh <tree-sha>
#
# The "All checks passed" job of ci.yml uploads an artifact named
# ci-passed-<tree-sha> once everything it requires has passed. This script
# looks for that artifact and appends `run=none` to $GITHUB_OUTPUT when a
# trustworthy run uploaded it. Any doubt or error leaves the output unset, and
# the caller then runs everything.
#
# Needs GH_TOKEN (actions: read) and GITHUB_REPOSITORY.
set -uo pipefail

tree=${1:?usage: tree-already-passed.sh <tree-sha>}
repo=${GITHUB_REPOSITORY:?}

run_ids=$(gh api "repos/$repo/actions/artifacts?name=ci-passed-$tree&per_page=30" \
  --jq '.artifacts[] | select(.expired | not) | .workflow_run.id') || {
  echo "Could not list artifacts; running everything."
  exit 0
}

for run_id in $run_ids; do
  # Trust only a finished, successful pull request run of this workflow from a
  # branch of this repository. A fork's run can upload an artifact under any
  # name, so it never counts.
  passed=$(gh api "repos/$repo/actions/runs/$run_id" --jq '
    select(.path == ".github/workflows/ci.yml")
    | select(.event == "pull_request")
    | select(.status == "completed" and .conclusion == "success")
    | select(.head_repository.full_name == .repository.full_name)
    | .html_url') || continue
  if [[ -n "$passed" ]]; then
    echo "Tree $tree already passed CI: $passed"
    [[ -n "${GITHUB_OUTPUT:-}" ]] && echo "run=none" >> "$GITHUB_OUTPUT"
    exit 0
  fi
done

echo "No passing pull request run for tree $tree; running everything."
