# round1-a1-propose-sso

**tool: Bash**

```
openspec list --json; openspec instructions create --json
```

**result**

```
{
  "changes": [],
  "root": {
    "path": "<lab>/wt-sso",
    "source": "nearest"
  }
}
{
  "root": {
    "path": "<lab>/wt-sso",
    "source": "nearest"
  }
}
```

**tool: Bash**

```
ls -a; cat package.json 2>/dev/null; cat openspec/config.yaml 2>/dev/null; ls openspec openspec/specs 2>/dev/null; git ls-files | grep -v '^.claude' | head -80
```

**result**

```
.
..
.agents
.claude
.git
openspec
src
schema: spec-driven
references:
  - team-specs
openspec:
changes
config.yaml
specs

openspec/specs:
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
openspec/changes/archive/.gitkeep
openspec/config.yaml
openspec/specs/.gitkeep
src/login.js
src/session.js
```

**tool: Bash**

```
cat src/login.js src/session.js; ls openspec/changes; cat openspec/config.yaml
```

**result**

```
// Sign-in entry points for web-app.
export function signInWithPassword(email, password, users) {
  const user = users.find((u) => u.email === email && u.password === password);
  return user ? { userId: user.id, startedAt: Date.now() } : null;
}
// Session policy for web-app. Mirrors the shared auth spec.
export const SESSION_IDLE_DAYS = 30;

export function isExpired(lastSeen, now = Date.now()) {
  return now - lastSeen > SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;
}
archive
schema: spec-driven
references:
  - team-specs
```

**tool: Bash**

```
openspec context --json; openspec --help | head -40
```

**result**

```
{
  "root": {
    "path": "<lab>/wt-sso",
    "source": "nearest",
    "role": "openspec_root"
  },
  "members": [
    {
      "role": "referenced_store",
      "id": "team-specs",
      "path": "<lab>/team-specs",
      "fetch": "openspec show <spec-id> --type spec --store team-specs",
      "status": []
    }
  ],
  "status": []
}
Usage: openspec [options] [command]

AI-native system for spec-driven development

Options:
  -V, --version                      output the version number
  --no-color                         Disable color output
  -h, --help                         display help for command

Commands:
  version [options]                  Report the installed OpenSpec version and

... (1967 more characters)
```

**tool: Bash**

```
openspec list --specs --store team-specs --json; ls -R ../team-specs 2>/dev/null | head -30
```

**result**

```
This Bash command contains multiple operations. The following part requires approval: openspec list --specs --store team-specs --json; ls -R ../team-specs
```

Checking the shared `team-specs` store for existing auth specs that SSO has to fit with.

**tool: Bash**

```
openspec list --specs --store team-specs --json
```

**result**

```
{
  "specs": [
    {
      "id": "auth",
      "requirementCount": 2
    }
  ],
  "root": {
    "path": "<lab>/team-specs",
    "source": "store",
    "store_id": "team-specs"
  }
}
```

**tool: Bash**

```
openspec show auth --type spec --store team-specs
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
```

**tool: Bash**

```
openspec new change "add-enterprise-sso" && openspec status --change add-enterprise-sso --json
```

**result**

```
- Creating change 'add-enterprise-sso' with schema 'spec-driven'...
Created change 'add-enterprise-sso' at openspec/changes/add-enterprise-sso/
Schema: spec-driven
Next: openspec status --change add-enterprise-sso
{
  "changeName": "add-enterprise-sso",
  "schemaName": "spec-driven",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-sso",
    "changesDir": "<lab>/wt-sso/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "changeRoot": "<lab>/wt-sso/openspec/changes/add-enterprise-sso",
  "artifactPaths": {
    "proposal": {
      "outputPath": "proposal.md",
      "resolvedOutputPath": "<lab>/wt-sso/openspec/changes/add-enterprise-sso/proposal.md",
      "existingOutputP
... (2018 more characters)
```

**tool: Bash**

```
for a in proposal specs design tasks; do echo "=== $a"; openspec instructions $a --change add-enterprise-sso --json | python3 -c "import json,sys; d=json.load(sys.stdin); [print(k,':',d.get(k)) for k in ('instruction','template','rules','resolvedOutputPath')]"; done
```

**result**

```
A variable in this command can't be checked before it runs
```

**tool: Bash**

```
openspec instructions proposal --change add-enterprise-sso --json
```

**result**

```
{
  "changeName": "add-enterprise-sso",
  "artifactId": "proposal",
  "schemaName": "spec-driven",
  "changeDir": "<lab>/wt-sso/openspec/changes/add-enterprise-sso",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-sso",
    "changesDir": "<lab>/wt-sso/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "outputPath": "proposal.md",
  "resolvedOutputPath": "<lab>/wt-sso/openspec/changes/add-enterprise-sso/proposal.md",
  "existingOutputPaths": [],
  "description": "Initial proposal document outlining the change",
  "instruction": "Create the proposal document that establishes WHY this change is needed.\n\nSections:\n- **Why**: 1-2 sentences on the problem or opportunity.
... (5045 more characters)
```

**tool: Bash**

```
openspec instructions specs --change add-enterprise-sso --json
```

**result**

```
{
  "changeName": "add-enterprise-sso",
  "artifactId": "specs",
  "schemaName": "spec-driven",
  "changeDir": "<lab>/wt-sso/openspec/changes/add-enterprise-sso",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-sso",
    "changesDir": "<lab>/wt-sso/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "outputPath": "specs/**/*.md",
  "resolvedOutputPath": "<lab>/wt-sso/openspec/changes/add-enterprise-sso/specs/**/*.md",
  "existingOutputPaths": [],
  "description": "Detailed specifications for the change",
  "instruction": "Create specification files that define WHAT the system should do.\n\nA spec is a behavior contract, not an implementation plan.\n\nGood spec content:
... (8171 more characters)
```

**tool: Bash**

```
openspec instructions design --change add-enterprise-sso --json
```

**result**

```
{
  "changeName": "add-enterprise-sso",
  "artifactId": "design",
  "schemaName": "spec-driven",
  "changeDir": "<lab>/wt-sso/openspec/changes/add-enterprise-sso",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-sso",
    "changesDir": "<lab>/wt-sso/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "outputPath": "design.md",
  "resolvedOutputPath": "<lab>/wt-sso/openspec/changes/add-enterprise-sso/design.md",
  "existingOutputPaths": [],
  "description": "Technical design document with implementation details",
  "instruction": "Create the design document that explains HOW to implement the change.\n\nWhen to include design.md (create only if any apply):\n- Cross-cutti
... (2802 more characters)
```

**tool: Bash**

```
openspec instructions tasks --change add-enterprise-sso --json
```

**result**

```
{
  "changeName": "add-enterprise-sso",
  "artifactId": "tasks",
  "schemaName": "spec-driven",
  "changeDir": "<lab>/wt-sso/openspec/changes/add-enterprise-sso",
  "planningHome": {
    "kind": "repo",
    "root": "<lab>/wt-sso",
    "changesDir": "<lab>/wt-sso/openspec/changes",
    "defaultSchema": "spec-driven"
  },
  "outputPath": "tasks.md",
  "resolvedOutputPath": "<lab>/wt-sso/openspec/changes/add-enterprise-sso/tasks.md",
  "existingOutputPaths": [],
  "description": "Implementation checklist with trackable tasks",
  "instruction": "Create the task list that breaks down the implementation work.\n\nBefore writing tasks, check design.md for Open Questions. If any of them\nwould change
... (3841 more characters)
```

**tool: Write**

```
<lab>/wt-sso/openspec/changes/add-enterprise-sso/proposal.md
```

**result**

```
File created successfully at: <lab>/wt-sso/openspec/changes/add-enterprise-sso/proposal.md (file state is current in your context — no need to Read it back)
```

Proposal is written. Now the `enterprise-sso` spec.

**tool: Write**

```
<lab>/wt-sso/openspec/changes/add-enterprise-sso/specs/enterprise-sso/spec.md
```

**result**

```
File created successfully at: <lab>/wt-sso/openspec/changes/add-enterprise-sso/specs/enterprise-sso/spec.md (file state is current in your context — no need to Read it back)
```

**tool: Write**

```
<lab>/wt-sso/openspec/changes/add-enterprise-sso/design.md
```

**result**

```
File created successfully at: <lab>/wt-sso/openspec/changes/add-enterprise-sso/design.md (file state is current in your context — no need to Read it back)
```

**tool: Write**

```
<lab>/wt-sso/openspec/changes/add-enterprise-sso/tasks.md
```

**result**

```
File created successfully at: <lab>/wt-sso/openspec/changes/add-enterprise-sso/tasks.md (file state is current in your context — no need to Read it back)
```

**tool: Bash**

```
openspec validate add-enterprise-sso --strict; openspec status --change add-enterprise-sso
```

**result**

```
Change 'add-enterprise-sso' is valid
- Loading change status...
Change: add-enterprise-sso
Schema: spec-driven
Change root: <lab>/wt-sso/openspec/changes/add-enterprise-sso
Progress: 4/4 artifacts complete

[x] proposal
[x] specs
[x] design
[x] tasks

All planning artifacts complete!
Next: openspec instructions apply --change "add-enterprise-sso" --json

Spec updates:
  enterprise-sso: pending, planned against 4e0465f
    + SSO connection configuration: pending
    + Verified email domains: pending
    + SSO sign-in: pending
    + Assertion validation: pending
    + User matching and provisioning: pending
    + SSO enforcement: pending
    + SSO session lifetime: pending
    + SSO audit even
... (11 more characters)
```

I created the change `add-enterprise-sso` in `openspec/changes/add-enterprise-sso/`. It passes `openspec validate --strict`, and all four artifacts are done. I haven't touched any project code.

- **`proposal.md`**: Covers why SSO is needed and what it changes, with one new capability, `enterprise-sso`. Not included: SCIM, IdP-initiated login and single logout.
- **`specs/enterprise-sso/spec.md`**: Eight requirements, each with scenarios:
  - SSO connection configuration
  - Verified email domains
  - SSO sign-in
  - Assertion validation
  - User matching and just-in-time provisioning
  - SSO enforcement, which blocks password sign-in on an organization's verified domains
  - SSO session lifetime
  - Audit events
- **`design.md`**: Recommends a managed provider such as WorkOS behind a thin `SsoProvider` interface, with domain-routed sign-in that carries a single-use `state` value. Users are matched by the IdP's subject identifier first, then by verified-domain email. It also covers risks and a rollout and rollback plan.
- **`tasks.md`**: Six task groups. Each task states how to verify it, and each group includes its own tests and docs.

I didn't edit the shared `auth` spec in `team-specs`. SSO sessions follow its existing 30-day idle expiry, and the SSO-only rule lives in the new capability. If other apps need to honor that rule, that would be a follow-up change to `auth`.

I assumed OIDC and SAML 2.0, SP-initiated login only, and one connection per organization. These are recorded in the artifacts.

Two open questions are in `design.md`:
- **Vendor choice:** WorkOS is only a recommendation. It affects the provider-adapter and admin-setup tasks, not the specs.
- **Break-glass access:** What happens when an organization is locked out of its IdP. If you want an owner account exempt from enforcement, the enforcement requirement and tasks 5.x would change. I'd settle this before apply.

The plan is ready for review. When you're ready, ask me to apply it.

---

turns: 19, duration: 79s

