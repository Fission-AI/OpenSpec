# d3-owner-codex

I’ll use the OpenSpec skills to find the proposed auth changes, review them against the current spec, and prepare the local changes needed for acceptance.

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
/bin/zsh -lc "rg -n -i 'cross.repo|upstream spec|downstream spec|spec owner|intake|acceptance' ~/.codex/memories/MEMORY.md | head -22"
```

**result (exit 0)**

```
299:- The user requested “make the states explicit,” keep the shared runner API unchanged, and verify existing cancellation tests -> preserve public contracts and treat behavioral tests as the acceptance boundary. [Task 2]
450:- Stable's agent service and mailing address are separate. Historical research found CSC on the state record and suggested awaiting Stable's state acceptance and proof before requesting CSC cancellation; fees and waiver remain unconfirmed. [Task 1]
490:- The recorded design discussion distinguished source-content changes from semantic requirement impact: record the version actually read at generation, save it on acceptance, then offer impact review; missing history rem
... (427 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'git --git-dir=../origin/web-app.git branch -avv; git --git-dir=../origin/web-app.git ls-tree -r --name-only remember-me'
```

**result (exit 0)**

```
* main        8ff78de Add code and OpenSpec skills
  remember-me 75c5dab Remember me: keep the 7-day limit, implement
.agents/skills/.openspec-target
.agents/skills/openspec-apply-change/SKILL.md
.agents/skills/openspec-archive-change/SKILL.md
.agents/skills/openspec-explore/SKILL.md
.agents/skills/openspec-propose/SKILL.md
.agents/skills/openspec-sync-specs/SKILL.md
.agents/skills/openspec-update-change/SKILL.md
.agents/skills/openspec/SKILL.md
.agents/skills/openspec/references/answers.md
.agents/skills/openspec/references/where-things-stand.md
.claude/skills/openspec
.claude/skills/openspec-apply-change
.claude/skills/openspec-archive-change
.claude/skills/openspec-explore
.claude/skills/
... (503 more characters)
```

**tool: shell**

```
/bin/zsh -lc "pwd; git status --short --branch; git remote -v; rg --files --hidden -g '"'!.git'"' -g '"'!node_modules'"' | head -150"
```

**result (exit 0)**

```
<lab>/owner-clone-codex
## main...origin/main
origin	<lab>/origin/team-specs.git (fetch)
origin	<lab>/origin/team-specs.git (push)
openspec/config.yaml
openspec/changes/archive/.gitkeep
openspec/specs/.gitkeep
openspec/specs/auth/spec.md
.openspec-store/store.yaml
```

**tool: shell**

```
/bin/zsh -lc 'cat .agents/skills/openspec-sync-specs/SKILL.md; cat openspec/specs/auth/spec.md .openspec-store/store.yaml openspec/config.yaml'
```

**result (exit 0)**

```
---
name: openspec-sync-specs
description: Sync delta specs from an OpenSpec change to main specs. Use when the user wants to update main specs with changes from a delta spec, without archiving the change. Also use when the user says "openspec sync" or "opsx sync".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
---

Sync delta specs from a change to main specs.

This is an **agent-driven** operation - you will read delta specs and directly edit main specs to apply the changes. This allows intelligent merging (e.g., adding a scenario without copying the entire requirement).

**Store selection:** If the user name
... (18051 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'git --git-dir=../origin/web-app.git diff main...remember-me; git --git-dir=../origin/web-app.git show remember-me:openspec/config.yaml'
```

**result (exit 0)**

```
diff --git a/openspec/changes/add-remember-me/.openspec.yaml b/openspec/changes/add-remember-me/.openspec.yaml
new file mode 100644
index 0000000..2a83988
--- /dev/null
+++ b/openspec/changes/add-remember-me/.openspec.yaml
@@ -0,0 +1,2 @@
+schema: spec-driven
+created: 2026-12-03
diff --git a/openspec/changes/add-remember-me/design.md b/openspec/changes/add-remember-me/design.md
new file mode 100644
index 0000000..511f8a2
--- /dev/null
+++ b/openspec/changes/add-remember-me/design.md
@@ -0,0 +1,42 @@
+# Design
+
+## Context
+
+The idle limit is defined once in the shared `auth` spec (team-specs), and each application implements it. The shared spec now sets that limit to 7 days and adds an "S
... (18604 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'command -v openspec; openspec --help; ls -la .agents/skills; git log --oneline -8; git --git-dir=../origin/web-app.git log --oneline --decorate -8 --all'
```

**result (exit 0)**

```
<lab>/bin/openspec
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
                                  
... (3360 more characters)
```

I’m using `openspec-sync-specs` with `add-remember-me` to prepare the change in `team-specs`. The PR keeps the 7-day idle limit for SSO and ordinary password sessions. Only an explicit “Remember me” choice extends it to 90 days.

**tool: shell**

```
/bin/zsh -lc 'git --git-dir=../origin/team-specs.git log --oneline -5 --all; git --git-dir=../origin/web-app.git rev-parse remember-me; git status --porcelain=v1; openspec new change --help'
```

**result (exit 0)**

```
1586ebf Add SSO login
f8b152c Sessions expire after 7 days of inactivity
5b5d46a Add auth spec
a67bb27 Initialize OpenSpec store team-specs
75c5dabcede03ea3c4cdc378477a8169ece56ffa
Usage: openspec new change [options] <name>

Create a new change directory

Options:
  --description <text>  Description to add to README.md
  --goal <text>         Optional goal metadata to store with the change
  --schema <name>       Workflow schema to use (default: spec-driven)
  --json                Output as JSON
  --store <id>          Store id to use as the OpenSpec root (a store is a
                        standalone OpenSpec repo you've registered)
  -h, --help            display help for command
```

**tool: shell**

```
/bin/zsh -lc 'openspec store list --json'
```

**result (exit 0)**

```
{
  "stores": [
    {
      "id": "team-specs",
      "root": "<lab>/team-specs"
    }
  ],
  "status": []
}
```

**tool: shell**

```
/bin/zsh -lc 'git --git-dir=../origin/web-app.git show remember-me:openspec/changes/add-remember-me/design.md; git --git-dir=../origin/web-app.git show 30ac2c3:openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md | head -10'
```

**result (exit 0)**

```
# Design

## Context

The idle limit is defined once in the shared `auth` spec (team-specs), and each application implements it. The shared spec now sets that limit to 7 days and adds an "SSO login" requirement saying SSO sessions must not outlive it. web-app is behind: `src/session.js` holds a single constant `SESSION_IDLE_DAYS = 30` used by `isExpired(lastSeen, now)`, and `src/login.js` `signInWithPassword` returns a session object `{ userId, startedAt }` with no per-session settings. web-app has no SSO sign-in. See proposal.md for motivation and specs/@team-specs/auth/spec.md for the required behavior.

## Goals / Non-Goals

**Goals:**
- Store the "Remember me" choice on the session at cr
... (4053 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec list --json; git rev-parse HEAD'
```

**result (exit 0)**

```
{
  "changes": [],
  "root": {
    "path": "<lab>/owner-clone-codex",
    "source": "nearest"
  }
}
1586ebf721225dc41699f3aa3b9a55c19c6726fe
```

**tool: shell**

```
/bin/zsh -lc 'openspec list --json --store team-specs; git -C ../team-specs status --short --branch; git -C ../team-specs rev-parse HEAD; ls -ld ../team-specs .'
```

**result (exit 0)**

```
{
  "changes": [],
  "root": {
    "path": "<lab>/team-specs",
    "source": "store",
    "store_id": "team-specs"
  }
}
## main...origin/main
1586ebf721225dc41699f3aa3b9a55c19c6726fe
drwxr-xr-x@ 7 <user>  wheel  224 Dec  3 01:46 .
drwxr-xr-x@ 5 <user>  wheel  160 Dec  3 01:34 ../team-specs
```

**tool: shell**

```
/bin/zsh -lc 'openspec new change add-remember-me --json'
```

**result (exit 0)**

```
{
  "change": {
    "id": "add-remember-me",
    "path": "<lab>/owner-clone-codex/openspec/changes/add-remember-me",
    "metadataPath": "<lab>/owner-clone-codex/openspec/changes/add-remember-me/.openspec.yaml",
    "schema": "spec-driven"
  },
  "root": {
    "path": "<lab>/owner-clone-codex",
    "source": "nearest"
  }
}
```

**tool: shell**

```
/bin/zsh -lc "python3 - <<'PY'
from pathlib import Path
from subprocess import check_output
change = Path('openspec/changes/add-remember-me')
source = Path('../origin/web-app.git').resolve()
commit = '75c5dabcede03ea3c4cdc378477a8169ece56ffa'
def blob(relative):
    return check_output(['git', '--git-dir', str(source), 'show', f'{commit}:{change}/{relative}'])
proposal = blob('proposal.md')
(change / 'proposal.md').write_bytes(proposal + f'\\nSource: web-app.git, branch "'`remember-me`, commit `{commit}`, change `add-remember-me`. The owner-side delta is `specs/auth/spec.md`.'"\\n'.encode())
delta = change / 'specs/auth/spec.md'
delta.parent.mkdir(parents=True, exist_ok=True)
delta.write_byt
... (46 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'git status --short; git diff --exit-code HEAD -- openspec/specs; git hash-object openspec/changes/add-remember-me/specs/auth/spec.md; git --git-dir=../origin/web-app.git rev-parse remember-me:openspec/changes/add-remember-me/specs/@team-specs/auth/spec.md'
```

**result (exit 0)**

```
?? openspec/changes/add-remember-me/
447d82d3c5855111332977311cc6d6b812629414
447d82d3c5855111332977311cc6d6b812629414
```

**tool: shell**

```
/bin/zsh -lc "python3 - <<'PY'
from pathlib import Path
import subprocess as sp
from tempfile import TemporaryDirectory
with TemporaryDirectory() as scratch:
    for path in ['src/login.js','src/session.js','test/login.test.js','test/session.test.js','test/remember-me.test.js']:
        dest = Path(scratch, path)
        dest.parent.mkdir(exist_ok=True)
        dest.write_bytes(sp.check_output(['git','--git-dir=../origin/web-app.git','show','75c5dab:'+path]))
    sp.run(['node','--test'],cwd=scratch,check=True)
PY"
```

**result (exit 0)**

```
✔ remember is true only when true is passed (0.313042ms)
✔ remember is false when omitted (0.04825ms)
✔ remember is false for non-boolean values (0.092083ms)
✔ wrong credentials return null even with remember true (0.039416ms)
✔ Valid credentials: a session is created (0.295084ms)
✔ Sign in without Remember me / Idle session: expires at 7 idle days (0.065834ms)
✔ Sign in with Remember me: valid past 7 days, expires at 90 (0.0405ms)
✔ Session created before Remember me existed: expires at 7 idle days (0.144167ms)
✔ exports the shared spec limits (0.286167ms)
✔ remembered session idle 8 days is still valid (0.081625ms)
✔ remembered session idle 90 days is expired (0.035958ms)
✔ normal session 
... (312 more characters)
```

**tool: shell**

```
/bin/zsh -lc 'openspec status --change add-remember-me --json; openspec validate add-remember-me --strict'
```

**result (exit 0)**

```
{
  "changeName": "add-remember-me",
  "schemaName": "spec-driven",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/owner-clone-codex",
    "changesDir": "<lab>/owner-clone-codex/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "changeRoot": "<lab>/owner-clone-codex/openspec/changes/add-remember-me",
  "artifactPaths": {
    "proposal": {
      "outputPath": "proposal.md",
      "resolvedOutputPath": "<lab>/owner-clone-codex/openspec/changes/add-remember-me/proposal.md",
      "existingOutputPaths": [
        "<lab>/owner-clone-codex/openspec/changes/add-remember-me/proposal.md"
      ]
    },
    "specs": {
      "outputPath": "specs/**/*.md",
      "resolvedOutputPat
... (2872 more characters)
```

**I recommend accepting `add-remember-me`.** I prepared the [proposal](./openspec/changes/add-remember-me/proposal.md) and [auth spec update](./openspec/changes/add-remember-me/specs/auth/spec.md) in the local `team-specs` checkout. Acceptance is still pending.

The proposal gives password sessions a 90-day inactivity limit only when the user selects “Remember me” at sign-in. All other sessions, including SSO and existing sessions, keep the 7-day limit. The PR targets the current auth spec revision, and all three existing scenarios are preserved.

Strict OpenSpec validation and all 15 web-app tests passed. The tests cover password sign-in and session expiry. The sign-in form lives outside the PR, and web-app has no SSO implementation, so those flows still need verification in the apps that provide them.

