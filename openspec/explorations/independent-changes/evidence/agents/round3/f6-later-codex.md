# f6-later-codex

I’ll use the OpenSpec skill to check which changes are active and what’s left in each one.

**tool: shell**

```
/bin/zsh -lc 'cat .agents/skills/openspec/SKILL.md'
```

**result (exit 0)**

```
---
name: openspec
description: The starting point for anything OpenSpec. Use when the user asks for OpenSpec work without naming a skill, is unsure how to do something in OpenSpec, asks where a change stands or what to do next, or asks for several OpenSpec steps at once. Also use when the user says "openspec" and no more specific OpenSpec skill fits.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
  references: "eac6a9f83d3b"
---

OpenSpec helps people and coding agents agree on what software should do, and keeps that agreement true as the code changes. Each change is planned as an update to the specs, reviewed
... (2927 more characters)
```

**tool: shell**

```
/bin/zsh -lc "rg -n -i 'tool-registry|f6-later' ~/.codex/memories/MEMORY.md"
```

**tool: shell**

```
/bin/zsh -lc "rg --files --hidden -g '"'!node_modules'"' -g '"'!.git'"' -g '"'!openspec/changes/archive/**'"' -g '"'!**/skills/**'"' | head -120"
```

**result (exit 0)**

```
src/tools.js
openspec/config.yaml
openspec/specs/.gitkeep
```

**tool: shell**

```
/bin/zsh -lc 'cat .agents/skills/openspec/references/where-things-stand.md'
```

**result (exit 0)**

```
# Where things stand

Use this when the user asks where things stand or what to do next. Look before you answer:

- `openspec list --json` lists the changes in progress.
- `openspec status --change "<name>" --json` shows which parts of a change's plan exist and what comes next. `openspec status --all --json` does this for every change.
- `openspec show "<name>"` prints a change or a spec.
- If the user names a store, add `--store <id>` to each of these. `openspec store list --json` lists the stores.

Say where things stand in a sentence or two, name the next step and the skill that does it, and offer to do it. Do not start it until they say so.
```

**tool: shell**

```
/bin/zsh -lc 'ls -la openspec/changes'
```

**result (exit 0)**

```
total 0
drwxr-xr-x@ 3 <user>  wheel   96 Dec  3 03:05 .
drwxr-xr-x@ 5 <user>  wheel  160 Dec  3 03:05 ..
drwxr-xr-x@ 4 <user>  wheel  128 Dec  3 03:05 archive
```

**tool: shell**

```
/bin/zsh -lc 'openspec list --json'
```

**result (exit 0)**

```
{
  "changes": [],
  "proposedUpdates": [
    {
      "change": "2026-12-03-add-warp-support",
      "archived": true,
      "updates": [
        {
          "file": "spec-updates/core-specs/ai-tool-paths/spec.md",
          "reference": "core-specs",
          "spec": "ai-tool-paths",
          "base": "7175627ae7332c50ec07e4397fa55498ee33430c",
          "comparedWith": {
            "revision": "4a07ec53ed42092537e632fbc3d694354aaa1ab5",
            "branch": "main",
            "root": "<lab>/core-specs",
            "specPath": "<lab>/core-specs/openspec/specs/ai-tool-paths/spec.md"
          },
          "requirements": [
            {
              "name": "Path configuration for supp
... (257 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/config.yaml src/tools.js'
```

**result (exit 0)**

```
schema: spec-driven
references:
  - core-specs
// AI tools OpenSpec can install skills for. Mirrors the shared ai-tool-paths spec.
export const AI_TOOLS = [
  { value: 'claude', name: 'Claude Code', skillsDir: '.claude', detectionPaths: ['.claude'] },
  { value: 'cursor', name: 'Cursor', skillsDir: '.cursor', detectionPaths: ['.cursor'] },
  { value: 'devin', name: 'Devin Desktop', skillsDir: '.devin', detectionPaths: ['.devin'] },
  { value: 'kimi', name: 'Kimi Code', skillsDir: '.kimi-code', detectionPaths: ['.kimi-code'] },
  { value: 'hermes', name: 'Hermes Agent', skillsDir: '.hermes', detectionPaths: ['.hermes'] },
  { value: 'warp', name: 'Warp', skillsDir: '.warp', detectionPaths: ['
... (117 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/changes/archive/2026-12-03-add-warp-support/spec-updates/core-specs/ai-tool-paths/spec.md ../core-specs/openspec/specs/ai-tool-paths/spec.md'
```

**result (exit 0)**

```
<!-- Proposed update to openspec/specs/ai-tool-paths/spec.md in core-specs, written against revision 7175627ae7332c50ec07e4397fa55498ee33430c -->

## MODIFIED Requirements

### Requirement: Path configuration for supported tools

The `AI_TOOLS` array SHALL include `skillsDir` for tools that support the Agent Skills specification.

#### Scenario: Claude Code paths defined

- **WHEN** looking up the `claude` tool
- **THEN** `skillsDir` SHALL be `.claude`

#### Scenario: Cursor paths defined

- **WHEN** looking up the `cursor` tool
- **THEN** `skillsDir` SHALL be `.cursor`

#### Scenario: Devin Desktop paths defined

- **WHEN** looking up the `devin` tool
- **THEN** `skillsDir` SHALL be `.devin
... (5097 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'rg --files --hidden openspec/changes/archive'
```

**result (exit 0)**

```
openspec/changes/archive/2026-12-03-add-warp-support/proposal.md
openspec/changes/archive/2026-12-03-add-warp-support/spec-updates/core-specs/ai-tool-paths/spec.md
openspec/changes/archive/2026-12-03-add-warp-support/tasks.md
openspec/changes/archive/2026-12-03-add-warp-support/.openspec.yaml
openspec/changes/archive/.gitkeep
```

**tool: shell**

```
/bin/zsh -lc 'openspec --help'
```

**result (exit 0)**

```
Usage: openspec [options] [command]

AI-native system for spec-driven development

Options:
  -V, --version                      output the version number
  --no-color                         Disable color output
  -h, --help                         display help for command

Commands:
  version [options]                  Report the installed OpenSpec version and
                                     update availability
  init [options] [path]              Initialize OpenSpec in your project
  update [options] [path]            Update OpenSpec instruction files
  install [version]                  Install the standalone openspec, which runs
                                     without Node.js 
... (2401 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'cat openspec/changes/archive/2026-12-03-add-warp-support/{tasks,proposal}.md'
```

**result (exit 0)**

```
## 1. Registry
- [x] 1.1 Add the warp entry to src/tools.js
- [x] 1.2 Check findTool("warp") returns it
## Why
Warp reads project skills from `.warp/skills`. Users who work in Warp cannot pick it in the tool registry today.

## What Changes
- Add a `warp` entry to the tool registry, with `skillsDir` `.warp` and detection by a `.warp` folder or a `WARP.md` file.
- The shared ai-tool-paths spec gains two Warp scenarios under "Path configuration for supported tools".
```

**No OpenSpec changes are active in this repo.** `add-warp-support` is archived, and both registry tasks are checked off.

One shared-spec update is still open. `core-specs` already covers Warp path detection. The remaining proposal says that even in `commands` mode, Warp keeps skills in `.warp/skills/` and users invoke them directly by `/openspec-*` name without command files.

The next step is to review that one scenario for inclusion in `core-specs`, preserving the newer DeepSeek Harness scenario in the same requirement.

