# a2-propose-expiry.jsonl

**tool: Bash**

```
openspec list --json; openspec instructions create --json
```

**result**

```
{
  "changes": [],
  "root": {
    "path": "<lab>/wt-expiry",
    "source": "nearest"
  }
}
{
  "references": [
    {
      "store_id": "team-specs",
      "root": "<lab>/team-specs",
      "specs": [
        {
          "id": "auth",
          "summary": "Shared authentication behavior for every application."
        }
      ],
      "fetch": "openspec show <spec-id> --type spec --store team-specs",
      "propose": "keep the change in this repo and write its delta at specs/@team-specs/<spec-id>/spec.md. Do not create the change in this store, restate the spec locally, or edit this store's files.",
      "status": []
    }
  ],
  "root": {
    "path": "<lab>/wt-expiry",
    "source": "neare
... (9 more characters)
```

**tool: Bash**

```
openspec show auth --type spec --store team-specs; ls; ls openspec; cat openspec/config.yaml 2>/dev/null; grep -rniE "expir|30 ?days|session" --include=* -l . --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.claude 2>/dev/null | head -20
```

**result**

```
Using OpenSpec root: team-specs (<lab>/team-specs)
# auth Specification

## Purpose
Shared authentication behavior for every application.

## Requirements

### Requirement: Password login
The system SHALL let a user sign in with an email address and password.

#### Scenario: Valid credentials
- **WHEN** a user submits a valid email and password
- **THEN** the system creates a session

### Requirement: Session expiry
The system SHALL expire a session after 30 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 30 days
- **THEN** the system requires the user to sign in again

openspec
src
changes
config.yaml
specs
schema: spec-driven
references:
  - team-spe
... (42 more characters)
```

**tool: Bash**

```
cat openspec/config.yaml; find openspec src -type f | head -50; grep -rniE "expir|30|session|days" src | head -20
```

**result**

```
schema: spec-driven
references:
  - team-specs
openspec/specs/.gitkeep
openspec/changes/archive/.gitkeep
openspec/config.yaml
src/session.js
src/login.js
src/session.js:1:// Session policy for web-app. Mirrors the shared auth spec.
src/session.js:2:export const SESSION_IDLE_DAYS = 30;
src/session.js:4:export function isExpired(lastSeen, now = Date.now()) {
src/session.js:5:  return now - lastSeen > SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;
```

**tool: Bash**

```
openspec new change shorten-session-expiry && openspec status --change shorten-session-expiry --json
```

**result**

```
- Creating change 'shorten-session-expiry' with schema 'spec-driven'...
Created change 'shorten-session-expiry' at openspec/changes/shorten-session-expiry/
Schema: spec-driven
Next: openspec status --change shorten-session-expiry
{
  "changeName": "shorten-session-expiry",
  "schemaName": "spec-driven",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-expiry",
    "changesDir": "<lab>/wt-expiry/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "changeRoot": "<lab>/wt-expiry/openspec/changes/shorten-session-expiry",
  "artifactPaths": {
    "proposal": {
      "outputPath": "proposal.md",
      "resolvedOutputPath": "<lab>/wt-expiry/openspec/changes/shorten-session-exp
... (2089 more characters)
```

**tool: Bash**

```
cat src/session.js src/login.js; cd openspec/changes/shorten-session-expiry; cd - >/dev/null; openspec instructions proposal --change shorten-session-expiry --json | head -60
```

**result**

```
This Bash command contains multiple operations. The following part requires approval: cat src/session.js src/login.js; cd openspec/changes/shorten-session-expiry; cd - ; openspec instructions proposal --change shorten-session-expiry --json
```

**tool: Read**

```
<lab>/wt-expiry/src/session.js
```

**result**

```
1	// Session policy for web-app. Mirrors the shared auth spec.
2	export const SESSION_IDLE_DAYS = 30;
3	
4	export function isExpired(lastSeen, now = Date.now()) {
5	  return now - lastSeen > SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;
6	}
7
```

**tool: Read**

```
<lab>/wt-expiry/src/login.js
```

**result**

```
1	// Sign-in entry points for web-app.
2	export function signInWithPassword(email, password, users) {
3	  const user = users.find((u) => u.email === email && u.password === password);
4	  return user ? { userId: user.id, startedAt: Date.now() } : null;
5	}
6
```

**tool: Bash**

```
openspec instructions proposal --change shorten-session-expiry --json
```

**result**

```
{
  "changeName": "shorten-session-expiry",
  "artifactId": "proposal",
  "schemaName": "spec-driven",
  "changeDir": "<lab>/wt-expiry/openspec/changes/shorten-session-expiry",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-expiry",
    "changesDir": "<lab>/wt-expiry/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "outputPath": "proposal.md",
  "resolvedOutputPath": "<lab>/wt-expiry/openspec/changes/shorten-session-expiry/proposal.md",
  "existingOutputPaths": [],
  "description": "Initial proposal document outlining the change",
  "instruction": "Create the proposal document that establishes WHY this change is needed.\n\nSections:\n- **Why**: 1-2 sentences on the
... (5153 more characters)
```

Writing the proposal now. The session expiry rule is in the shared `auth` spec in team-specs, so the delta goes in this repo at `specs/@team-specs/auth/spec.md`.

**tool: Write**

```
<lab>/wt-expiry/openspec/changes/shorten-session-expiry/proposal.md
```

**result**

```
File created successfully at: <lab>/wt-expiry/openspec/changes/shorten-session-expiry/proposal.md (file state is current in your context — no need to Read it back)
```

**tool: Bash**

```
openspec instructions specs --change shorten-session-expiry --json | python3 -c "import json,sys; d=json.load(sys.stdin); print(d['instruction']); print(d['template']); print(d.get('rules'))"; openspec instructions design --change shorten-session-expiry --json | python3 -c "import json,sys; d=json.load(sys.stdin); print(d['instruction']); print(d['template'])"
```

**result**

```
This Bash command contains multiple operations. The following parts require approval: python3 -c "import json,sys; d=json.load(sys.stdin); print(d['instruction']); print(d['template']); print(d.get('rules'))"; openspec instructions design --change shorten-session-expiry --json, python3 -c "import json,sys; d=json.load(sys.stdin); print(d['instruction']); print(d['template'])"
```

**tool: Bash**

```
openspec instructions specs --change shorten-session-expiry --json
```

**tool: Bash**

```
openspec instructions design --change shorten-session-expiry --json
```

**result**

```
{
  "changeName": "shorten-session-expiry",
  "artifactId": "specs",
  "schemaName": "spec-driven",
  "changeDir": "<lab>/wt-expiry/openspec/changes/shorten-session-expiry",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-expiry",
    "changesDir": "<lab>/wt-expiry/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "outputPath": "specs/**/*.md",
  "resolvedOutputPath": "<lab>/wt-expiry/openspec/changes/shorten-session-expiry/specs/**/*.md",
  "existingOutputPaths": [],
  "description": "Detailed specifications for the change",
  "instruction": "Create specification files that define WHAT the system should do.\n\nA spec is a behavior contract, not an implementation pla
... (8278 more characters)
```

**result**

```
{
  "changeName": "shorten-session-expiry",
  "artifactId": "design",
  "schemaName": "spec-driven",
  "changeDir": "<lab>/wt-expiry/openspec/changes/shorten-session-expiry",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-expiry",
    "changesDir": "<lab>/wt-expiry/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "outputPath": "design.md",
  "resolvedOutputPath": "<lab>/wt-expiry/openspec/changes/shorten-session-expiry/design.md",
  "existingOutputPaths": [],
  "description": "Technical design document with implementation details",
  "instruction": "Create the design document that explains HOW to implement the change.\n\nWhen to include design.md (create only if an
... (2909 more characters)
```

Writing the delta for the `auth` capability (`@team-specs/auth`).

**tool: Write**

```
<lab>/wt-expiry/openspec/changes/shorten-session-expiry/specs/@team-specs/auth/spec.md
```

**result**

```
File created successfully at: <lab>/wt-expiry/openspec/changes/shorten-session-expiry/specs/@team-specs/auth/spec.md (file state is current in your context — no need to Read it back)
```

**tool: Write**

```
<lab>/wt-expiry/openspec/changes/shorten-session-expiry/design.md
```

**result**

```
File created successfully at: <lab>/wt-expiry/openspec/changes/shorten-session-expiry/design.md (file state is current in your context — no need to Read it back)
```

**tool: Bash**

```
openspec instructions tasks --change shorten-session-expiry --json
```

**result**

```
Exit code 1
node:internal/modules/esm/resolve:275
    throw new ERR_MODULE_NOT_FOUND(
          ^

Error [ERR_MODULE_NOT_FOUND]: Cannot find module '~/fission/repos/openspec/.claude/worktrees/skills-pr-prompt-debt-6c586c/dist/cli/index.js' imported from ~/fission/repos/openspec/.claude/worktrees/skills-pr-prompt-debt-6c586c/bin/openspec.js
    at finalizeResolution (node:internal/modules/esm/resolve:275:11)
    at moduleResolve (node:internal/modules/esm/resolve:860:10)
    at defaultResolve (node:internal/modules/esm/resolve:984:11)
    at ModuleLoader.defaultResolve (node:internal/modules/esm/loader:780:12)
    at #cachedDefaultResolve (node:internal/modules/esm/loader:704:25)
    at Modul
... (370 more characters)
```

**tool: Bash**

```
openspec status --change shorten-session-expiry
```

**result**

```
- Loading change status...
Change: shorten-session-expiry
Schema: spec-driven
Change root: <lab>/wt-expiry/openspec/changes/shorten-session-expiry
Progress: 3/4 artifacts complete

[x] proposal
[x] specs
[x] design
[ ] tasks

Next: openspec instructions tasks --change "shorten-session-expiry" --json

Spec updates:
  auth (in team-specs): pending, planned against 071b982
    ~ Session expiry: pending
Next: Propose the pending updates to team-specs: in a team-specs checkout on its own branch, run: openspec sync <lab>/wt-expiry/openspec/changes/shorten-session-expiry
```

The CLI works for `status`, so the `instructions tasks` failure looks transient. I'll retry it.

**tool: Bash**

```
openspec instructions tasks --change shorten-session-expiry --json
```

**result**

```
{
  "changeName": "shorten-session-expiry",
  "artifactId": "tasks",
  "schemaName": "spec-driven",
  "changeDir": "<lab>/wt-expiry/openspec/changes/shorten-session-expiry",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-expiry",
    "changesDir": "<lab>/wt-expiry/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "outputPath": "tasks.md",
  "resolvedOutputPath": "<lab>/wt-expiry/openspec/changes/shorten-session-expiry/tasks.md",
  "existingOutputPaths": [],
  "description": "Implementation checklist with trackable tasks",
  "instruction": "Create the task list that breaks down the implementation work.\n\nBefore writing tasks, check design.md for Open Questions. If a
... (3947 more characters)
```

**tool: Write**

```
<lab>/wt-expiry/openspec/changes/shorten-session-expiry/tasks.md
```

**result**

```
File created successfully at: <lab>/wt-expiry/openspec/changes/shorten-session-expiry/tasks.md (file state is current in your context — no need to Read it back)
```

**tool: Bash**

```
openspec status --change shorten-session-expiry; openspec validate shorten-session-expiry
```

**result**

```
- Loading change status...
Change: shorten-session-expiry
Schema: spec-driven
Change root: <lab>/wt-expiry/openspec/changes/shorten-session-expiry
Progress: 4/4 artifacts complete

[x] proposal
[x] specs
[x] design
[x] tasks

All planning artifacts complete!
Next: openspec instructions apply --change "shorten-session-expiry" --json

Spec updates:
  auth (in team-specs): pending, planned against 071b982
    ~ Session expiry: pending
Next: Propose the pending updates to team-specs: in a team-specs checkout on its own branch, run: openspec sync <lab>/wt-expiry/openspec/changes/shorten-session-expiry
Change 'shorten-session-expiry' is valid
```

I've created the change `shorten-session-expiry` and written all four planning artifacts. `openspec validate` passes. I haven't edited any project code.

The 30-day rule lives in the shared `auth` spec in the `team-specs` store, not in this repo. Following the store's instructions, I kept the change here and wrote the spec delta at `specs/@team-specs/auth/spec.md`. I didn't edit team-specs itself.

The artifacts are in `openspec/changes/shorten-session-expiry/`:
- **`proposal.md`**:
  - **Why:** shorter idle sessions reduce the exposure of abandoned or stolen sessions.
  - **Modified capability:** `@team-specs/auth`.
  - **User impact:** users idle for 7–30 days will have to sign in again.
- **`specs/@team-specs/auth/spec.md`**: the "Session expiry" requirement changes from 30 to 7 days. It keeps the idle scenario and adds one for a session idle under 7 days.
- **`design.md`**: web-app's only expiry logic is `SESSION_IDLE_DAYS = 30` in `src/session.js`, so the plan is to change that one constant. I decided against a per-environment setting and against a grace period for existing sessions.
- **`tasks.md`**:
  1. Set `SESSION_IDLE_DAYS` to 7.
  2. Add boundary tests for `isExpired`.
  3. Run `openspec sync` from a team-specs checkout to propose the delta there.
  4. Note the forced re-sign-in in the release notes (in a workflow follow-up section).

"Every application" is covered by changing the shared spec. Other applications still have to change their own code, and I left that out of this repo's tasks.

One `openspec instructions tasks` call failed with a missing `dist/cli/index.js` error. A retry worked, so it looks transient.

The plan is ready for review. When you're ready, ask me to apply it.

---

turns: 20, duration: 42s

