#!/bin/sh
# queue.sh <file of run ids> [parallel]: run, measure and score every listed run.
# A run id is <task>.<arm>.<agent>.<rep>. Finished runs are skipped, so the queue can be restarted.
HERE="$(cd "$(dirname "$0")" && pwd)"; P="${2:-4}"
export HERE
grep -v '^#' "$1" | xargs -P "$P" -I{} sh -c 'sh "$HERE/run.sh" $(echo {} | tr . " ") && python3 "$HERE/metrics.py" {} && { [ -f "$LAB/out/{}/score.json" ] || python3 "$HERE/score.py" {}; }'
