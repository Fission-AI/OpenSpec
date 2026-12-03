#!/bin/bash
# E6 setup: two labs for real agent sessions. nested = prototype layout, external = today's layout.
REPO=${1:?}; HERE=$(cd "$(dirname "$0")" && pwd); L=$HERE/e6; rm -rf "$L"; mkdir -p "$L/bin"; cd "$L"
printf '#!/bin/bash\nexec node %s/bin/openspec.js "$@"\n' "$REPO" > bin/openspec; chmod +x bin/openspec
export PATH=$L/bin:$PATH XDG_DATA_HOME=$L/xdg-data XDG_CONFIG_HOME=$L/xdg-config OPENSPEC_TELEMETRY=0 DO_NOT_TRACK=1 CI=1
export GIT_AUTHOR_NAME=lab GIT_AUTHOR_EMAIL=lab@example.com GIT_COMMITTER_NAME=lab GIT_COMMITTER_EMAIL=lab@example.com
openspec store setup team-specs --path "$L/stores/team-specs" >/dev/null 2>&1
for kind in nested external; do
  mkdir $kind && cd $kind && git init -q -b main app && cd app
  openspec init --tools claude --scope project --no-animation . >/dev/null 2>&1
  rm -rf openspec/specs openspec/changes
  if [ $kind = nested ]; then printf 'store:\n  id: team-specs\n  path: .planning\n' > openspec/config.yaml; echo '.planning/' >> .gitignore
  else echo 'store: team-specs' > openspec/config.yaml; fi
  mkdir src; printf 'import http from "node:http";\n\nexport const server = http.createServer((req, res) => {\n  res.writeHead(404);\n  res.end("not found");\n});\n' > src/server.js
  printf '{"name":"app","type":"module","version":"0.0.1"}\n' > package.json
  git add -A; git commit -qm init; git worktree add -q ../wt-1 -b feat-health; cd ../..
done
ls nested/app/.claude 2>/dev/null; ls nested/app/.claude/skills | head -20; cat nested/wt-1/openspec/config.yaml
