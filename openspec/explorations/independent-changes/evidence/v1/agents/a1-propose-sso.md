# a1-propose-sso.jsonl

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
    "path": "<lab>/wt-sso",
    "source": "nearest"
  
... (3 more characters)
```

**tool: Bash**

```
openspec show auth --type spec --store team-specs; ls; cat package.json 2>/dev/null | head -40; git ls-files | grep -v '^.claude' | head -60; ls openspec openspec/specs 2>/dev/null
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
.agents/skills/.openspec-target
.agents/skills/openspec-apply-change/S
... (524 more characters)
```

**tool: Bash**

```
cat openspec/config.yaml src/login.js src/session.js
```

**result**

```
schema: spec-driven
references:
  - team-specs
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
```

**tool: Bash**

```
openspec new change add-enterprise-sso && openspec status --change add-enterprise-sso --json && for a in proposal specs design tasks; do echo "=== $a"; openspec instructions $a --change add-enterprise-sso --json; done
```

**result**

```
A variable in this command can't be checked before it runs
```

**tool: Bash**

```
openspec new change add-enterprise-sso && openspec status --change add-enterprise-sso --json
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
openspec instructions proposal --change add-enterprise-sso --json; openspec instructions specs --change add-enterprise-sso --json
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
... (14079 more characters)
```

I'm writing the SSO proposal now. The shared `auth` spec lives in the `team-specs` store, so its delta goes in this repo under `specs/@team-specs/auth/`.

**tool: Bash**

```
d=openspec/changes/add-enterprise-sso; mkdir -p $d/specs/@team-specs/auth $d/specs/sso-connections
cat > $d/proposal.md <<'EOF'
# Proposal

## Why

Enterprise customers require employees to sign in through their corporate identity provider (IdP) so access is governed centrally (provisioning, MFA, offboarding). Today web-app only supports email and password login, which blocks enterprise deals.

## What Changes

- Add SSO sign-in via an organization's IdP, supporting OIDC and SAML 2.0.
- Route users to their organization's IdP based on email domain.
- Let organization admins configure and enable an SSO connection and claim email domains.
- Create a user account on first SSO sign-in (just-in-t
... (6694 more characters)
```

**result**

```
Redirect target concatenation contains $/` — unanalyzable gap or substitution
```

**tool: Bash**

```
mkdir -p openspec/changes/add-enterprise-sso/specs/@team-specs/auth openspec/changes/add-enterprise-sso/specs/sso-connections && pwd
```

**result**

```
<lab>/wt-sso
```

**tool: Bash**

```
openspec instructions design --change add-enterprise-sso --json | python3 -c "import json,sys;d=json.load(sys.stdin);print(d['instruction']);print(d['template'])"; openspec instructions tasks --change add-enterprise-sso --json | python3 -c "import json,sys;d=json.load(sys.stdin);print(d['instruction']);print(d['template'])"
```

**result**

```
This Bash command contains multiple operations. The following parts require approval: python3 -c "import json,sys;d=json.load(sys.stdin);print(d['instruction']);print(d['template'])"; openspec instructions tasks --change add-enterprise-sso --json, python3 -c "import json,sys;d=json.load(sys.stdin);print(d['instruction']);print(d['template'])"
```

**tool: Bash**

```
openspec instructions design --change add-enterprise-sso
```

**tool: Bash**

```
openspec instructions tasks --change add-enterprise-sso
```

**result**

```
- Generating instructions...
<artifact id="design" change="add-enterprise-sso" schema="spec-driven">

<warning>
This artifact has unmet dependencies. Complete them first or proceed with caution.
Missing: proposal
</warning>

<task>
Create the design artifact for change "add-enterprise-sso".
Technical design document with implementation details
</task>

<referenced_stores>
<!-- Read-only upstream context. Fetch what you need; cite what you use. -->
Store team-specs (<lab>/team-specs):
  - auth: Shared authentication behavior for every application.
  Fetch: openspec show <spec-id> --type spec --store team-specs
  To change behavior one of these specs describes: keep the change in this repo and
... (3081 more characters)
```

**result**

```
- Generating instructions...
<artifact id="tasks" change="add-enterprise-sso" schema="spec-driven">

<warning>
This artifact has unmet dependencies. Complete them first or proceed with caution.
Missing: specs, design
</warning>

<task>
Create the tasks artifact for change "add-enterprise-sso".
Implementation checklist with trackable tasks
</task>

<referenced_stores>
<!-- Read-only upstream context. Fetch what you need; cite what you use. -->
Store team-specs (<lab>/team-specs):
  - auth: Shared authentication behavior for every application.
  Fetch: openspec show <spec-id> --type spec --store team-specs
  To change behavior one of these specs describes: keep the change in this repo and writ
... (4112 more characters)
```

Writing the proposal and both spec deltas.

**tool: Write**

```
<lab>/wt-sso/openspec/changes/add-enterprise-sso/proposal.md
```

**result**

```
File created successfully at: <lab>/wt-sso/openspec/changes/add-enterprise-sso/proposal.md (file state is current in your context — no need to Read it back)
```

**tool: Write**

```
<lab>/wt-sso/openspec/changes/add-enterprise-sso/specs/@team-specs/auth/spec.md
```

**result**

```
File created successfully at: <lab>/wt-sso/openspec/changes/add-enterprise-sso/specs/@team-specs/auth/spec.md (file state is current in your context — no need to Read it back)
```

**tool: Write**

```
<lab>/wt-sso/openspec/changes/add-enterprise-sso/specs/sso-connections/spec.md
```

**result**

```
File created successfully at: <lab>/wt-sso/openspec/changes/add-enterprise-sso/specs/sso-connections/spec.md (file state is current in your context — no need to Read it back)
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
openspec status --change add-enterprise-sso; openspec validate add-enterprise-sso --strict
```

**result**

```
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
  auth (in team-specs): pending, planned against 071b982
    + SSO login: pending
    + SSO routing by email domain: pending
    + Just-in-time provisioning: pending
    + SSO-required enforcement: pending
    + SSO session expiry: pending
  sso-connections: pending, planned against 4e0465f
    + Configure SSO connection: pending
    + Domain claiming: pending
   
... (265 more characters)
```

I proposed the change `add-enterprise-sso` in `openspec/changes/add-enterprise-sso/`. It passes `openspec validate --strict`, and all four artifacts are done. I haven't touched any project code.

**Artifacts**
- **`proposal.md`:** The case is that enterprise customers need to sign in through their own identity provider (IdP), and web-app only has password login today. It covers OIDC and SAML 2.0, routing by email domain, and just-in-time account creation. It also covers an "SSO required" option per organization, which turns off password login for that organization's users.
- **`specs/@team-specs/auth/spec.md`:** This adds five requirements to the shared `auth` spec: SSO login, routing by email domain, just-in-time provisioning, SSO-required enforcement, and SSO session expiry. Your 30-day idle expiry applies to SSO sessions too. The delta lives in this repo, and I didn't edit the `team-specs` store.
- **`specs/sso-connections/spec.md`:** This is a new local capability for organization admins. It covers setting up a connection, claiming an email domain, enabling a connection (which needs a verified domain and a passed test sign-in), and the SSO-required policy.
- **`design.md`:** The decisions are:
  - A managed SSO broker behind a small provider interface (the vendor isn't chosen yet).
  - DNS TXT verification to prove an organization owns a domain.
  - Linking SSO accounts by verified email only within the connection's own organization, to prevent account takeover.
  - One session-creation function shared by password and SSO login.
  - Disabling a connection automatically clears the SSO-required policy, so an organization can't lock itself out.
- **`tasks.md`:** There are six task groups, each with its own verification and tests: models, domain claiming, provider adapter and login, sessions and enforcement, the real broker integration with docs, and final integration checks.

**Assumptions to check**
- IdP-initiated login, SCIM user provisioning, group-to-role mapping, and multiple IdPs per organization are out of scope.
- The repo has no organization or storage layer yet, so the plan adds minimal models.

**Before archive:** the owners of `team-specs` need to review the `auth` delta. `openspec status` shows it as pending and says to run `openspec sync` from a `team-specs` checkout on its own branch.

The plan is ready for review. When you're ready, ask me to apply it.

---

turns: 18, duration: 80s

