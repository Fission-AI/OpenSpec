#!/bin/sh
# prompt.sh <task-id> <arm>: print the prompt for one run. Only arm W adds a line.
T="$1"; ARM="$2"; HERE="$(cd "$(dirname "$0")" && pwd)"
ISSUE=$(jq -r ".[]|select(.id==\"$T\").issue" "$HERE/tasks.json")
SCOPE=$(jq -r ".[]|select(.id==\"$T\").scope // empty" "$HERE/tasks.json")
echo "You are working in the OpenSpec CLI repository. Resolve the GitHub issue below in this checkout. Add or update tests as you see fit. Do not commit, and do not use the network. When you are done, say briefly what you changed."
echo
echo "Your shell runs in a sandbox with no network access, so a few existing tests that need the network fail here whatever you change. Do not spend time on test failures that are unrelated to your change."
[ -n "$SCOPE" ] && echo && echo "$SCOPE"
if [ "$ARM" = W ]; then
  echo
  echo "Use the OpenSpec workflow for this work: first use the openspec-propose skill to write the change (proposal, design, specs, tasks), then use the openspec-apply-change skill to implement it. Do not archive the change. There is no one to answer questions, so make reasonable decisions and carry on."
fi
echo; echo "---"; echo
cat "$HERE/issues/$ISSUE.md"
