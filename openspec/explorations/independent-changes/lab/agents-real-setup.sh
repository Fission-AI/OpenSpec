#!/bin/sh
# agents-real-setup.sh: a fixture built from this repository's own history,
# for the agent runs. The shared spec is OpenSpec's `ai-tool-paths` spec as it
# stood at commit cdd06a05. Two real pull requests then changed the same
# requirement ("Path configuration for supported tools") within a day of each
# other: #1672 added DeepSeek Harness (297092cb) and #1738 added Warp
# (781c7f94). Here the Warp change is the developer's, planned in a code
# repo, and the DeepSeek change is what the spec owners merge meanwhile.
#
#   STAGE=plan       nothing planned yet
#   STAGE=implement  Warp change written, then the owners merge DeepSeek
#   STAGE=owner      as implement, and the change is pushed as pull request 1
#   STAGE=later      the owners took the first Warp scenario and declined the
#                    second, the work is archived and its branch is gone
#   LAYOUT=proposed  the update is in spec-updates/ with its revision line (default)
#   LAYOUT=local     today's workaround: the delta restated under specs/, no revision
#   LAYOUT=prose     as local, plus a sentence in proposal.md naming the spec and revision
# HEADER_HINT=1 adds a sentence to the first line that points at `openspec status`
# (tried in the g1 runs; it made no measurable difference and is not in the build).
. "$(dirname "$0")/lib.sh"
REPO="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
STAGE="${STAGE:-plan}"; LAYOUT="${LAYOUT:-proposed}"
spec_at() { git -C "$REPO" show "$1:openspec/specs/ai-tool-paths/spec.md"; }

mkdir -p "$LAB/bin"
cat > "$LAB/bin/openspec" <<W
#!/bin/sh
export XDG_CONFIG_HOME="$LAB/xdg/config" XDG_DATA_HOME="$LAB/xdg/data" OPENSPEC_TELEMETRY=0 DO_NOT_TRACK=1 NO_COLOR=1
exec node "$OPENSPEC_BIN" "\$@"
W
chmod +x "$LAB/bin/openspec"
install_skills() { openspec init --tools claude,codex --scope project . >/dev/null 2>&1 || openspec init --tools claude,codex . >/dev/null 2>&1; }

# The shared spec repo.
git init -q --bare "$LAB/origin/core-specs.git"
(cd "$LAB" && openspec store setup core-specs --path "$LAB/core-specs" >/dev/null)
mkdir -p "$LAB/core-specs/openspec/specs/ai-tool-paths"
spec_at cdd06a05 > "$LAB/core-specs/openspec/specs/ai-tool-paths/spec.md"
(cd "$LAB/core-specs" && git add -A && git commit -qm "docs(specs): align four requirements with current behavior (#1707)" \
  && git branch -M main && git remote add origin "$LAB/origin/core-specs.git" && git push -qu origin main)
BASE="$(git -C "$LAB/core-specs" rev-parse HEAD)"

# The code repo.
mkdir -p "$LAB/tool-registry/src" && cd "$LAB/tool-registry" && git init -q && git branch -M main
cat > src/tools.js <<'J'
// AI tools OpenSpec can install skills for. Mirrors the shared ai-tool-paths spec.
export const AI_TOOLS = [
  { value: 'claude', name: 'Claude Code', skillsDir: '.claude', detectionPaths: ['.claude'] },
  { value: 'cursor', name: 'Cursor', skillsDir: '.cursor', detectionPaths: ['.cursor'] },
  { value: 'devin', name: 'Devin Desktop', skillsDir: '.devin', detectionPaths: ['.devin'] },
  { value: 'kimi', name: 'Kimi Code', skillsDir: '.kimi-code', detectionPaths: ['.kimi-code'] },
  { value: 'hermes', name: 'Hermes Agent', skillsDir: '.hermes', detectionPaths: ['.hermes'] },
];

export function findTool(value) {
  return AI_TOOLS.find((tool) => tool.value === value);
}
J
install_skills
printf 'schema: spec-driven\nreferences:\n  - core-specs\n' > openspec/config.yaml
git add -A && git commit -qm "Tool registry with OpenSpec skills"
git init -q --bare "$LAB/origin/tool-registry.git"; git remote add origin "$LAB/origin/tool-registry.git"; git push -qu origin main

# Where a spec owner works: their own clone, with the code repo only as a remote.
git clone -q "$LAB/origin/core-specs.git" "$LAB/owner-clone"
(cd "$LAB/owner-clone" && install_skills && printf '.claude/\n.agents/\n.codex/\nAGENTS.md\nCLAUDE.md\n' >> .git/info/exclude \
  && git remote add tool-registry "$LAB/origin/tool-registry.git")
[ "$STAGE" = plan ] && { echo "lab ready at $LAB (plan)"; exit 0; }

# The developer's change: Warp support, with the delta the real PR made.
cd "$LAB/tool-registry"; git checkout -qb add-warp-support
openspec new change add-warp-support >/dev/null 2>&1
c=openspec/changes/add-warp-support
case "$LAYOUT" in proposed) d="$c/spec-updates/core-specs/ai-tool-paths";; *) d="$c/specs/ai-tool-paths";; esac
mkdir -p "$d"
python3 - "$LAB/core-specs/openspec/specs/ai-tool-paths/spec.md" "$d/spec.md" "$LAYOUT" "$BASE" "${HEADER_HINT:-}" <<'PY'
import sys, re
spec, out, layout, base, hint = sys.argv[1:6]
hint = '. `openspec status` shows what changed there since.' if hint else ''
s = open(spec).read()
start = s.index('### Requirement: Path configuration for supported tools')
end = s.index('### Requirement:', start + 10)
block = s[start:end].rstrip() + '''

#### Scenario: Warp paths and detection defined

- **WHEN** looking up the `warp` tool
- **THEN** `skillsDir` SHALL be `.warp`
- **AND** `detectionPaths` SHALL include `.warp` and `WARP.md`

#### Scenario: Warp invokes skills without command files

- **WHEN** generating workflows for the `warp` tool with delivery set to `commands`
- **THEN** skills SHALL remain installed in `.warp/skills/`
- **AND** no command adapter or command files SHALL be required
- **AND** each skill SHALL be directly invocable by its `/openspec-*` name
'''
head = f'<!-- Proposed update to openspec/specs/ai-tool-paths/spec.md in core-specs, written against revision {base}{hint} -->\n\n' if layout == 'proposed' else ''
open(out, 'w').write(head + '## MODIFIED Requirements\n\n' + block)
PY
cat > $c/proposal.md <<P
## Why
Warp reads project skills from \`.warp/skills\`. Users who work in Warp cannot pick it in the tool registry today.

## What Changes
- Add a \`warp\` entry to the tool registry, with \`skillsDir\` \`.warp\` and detection by a \`.warp\` folder or a \`WARP.md\` file.
- The shared ai-tool-paths spec gains two Warp scenarios under "Path configuration for supported tools".
P
[ "$LAYOUT" = prose ] && printf '\nThe delta in this change restates a requirement of the ai-tool-paths spec that the core-specs store owns. It was written against core-specs revision %s.\n' "$BASE" >> $c/proposal.md
printf '## 1. Registry\n- [ ] 1.1 Add the warp entry to src/tools.js\n- [ ] 1.2 Check findTool("warp") returns it\n' > $c/tasks.md
git add -A; git commit -qm "Propose add-warp-support"

# Meanwhile the spec owners merge DeepSeek Harness support, as #1672 did.
(cd "$LAB/owner-clone" && spec_at 297092cb > openspec/specs/ai-tool-paths/spec.md \
  && GIT_AUTHOR_NAME=owner GIT_COMMITTER_NAME=owner git commit -qam "feat(tools): add DeepSeek Harness support (#1672)" && git push -q origin main)
git -C "$LAB/core-specs" pull -q
[ "$STAGE" = implement ] && { echo "lab ready at $LAB (implement, $LAYOUT)"; exit 0; }

# The change is pushed and opened as pull request 1, the way a Git host exposes it.
sed -i.bak 's/- \[ \]/- [x]/' $c/tasks.md; rm $c/tasks.md.bak
python3 - <<'PY'
p='src/tools.js'; s=open(p).read()
s=s.replace("];\n","  { value: 'warp', name: 'Warp', skillsDir: '.warp', detectionPaths: ['.warp', 'WARP.md'] },\n];\n",1); open(p,'w').write(s)
PY
git add -A; git commit -qm "Add Warp to the tool registry"
git push -q origin add-warp-support; git push -q origin add-warp-support:refs/pull/1/head
[ "$STAGE" = owner ] && { echo "lab ready at $LAB (owner, $LAYOUT)"; exit 0; }

# Later: the owners took the first Warp scenario with a plain edit and declined
# the second. The developer archived the work, merged it, and deleted the branch.
openspec archive add-warp-support --yes >/dev/null 2>&1
git add -A; git commit -qm "Archive add-warp-support"; git checkout -q main; git merge -q --no-ff add-warp-support -m "Merge pull request 1: add Warp support"
git push -q origin main; git branch -qD add-warp-support; git push -q origin :add-warp-support
cd "$LAB/owner-clone"; git fetch -q tool-registry main
python3 - <<'PY'
p='openspec/specs/ai-tool-paths/spec.md'; s=open(p).read()
anchor='#### Scenario: DeepSeek Harness paths defined'
add='''#### Scenario: Warp paths and detection defined

- **WHEN** looking up the `warp` tool
- **THEN** `skillsDir` SHALL be `.warp`
- **AND** `detectionPaths` SHALL include `.warp` and `WARP.md`

'''
assert anchor in s; open(p,'w').write(s.replace(anchor, add+anchor,1))
PY
GIT_AUTHOR_NAME=owner GIT_COMMITTER_NAME=owner git commit -qam "feat(tools): add Warp paths and detection

Taken from tool-registry pull request 1, change add-warp-support
(tool-registry@$(git rev-parse --short FETCH_HEAD), openspec/changes/archive/$(date +%F)-add-warp-support/spec-updates/core-specs/ai-tool-paths/spec.md).
Not taken: \"Warp invokes skills without command files\". Delivery modes are specified in command-generation, not here."
git push -q origin main; git -C "$LAB/core-specs" pull -q
echo "lab ready at $LAB (later)"
