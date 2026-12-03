# round1-a2-propose-expiry

**tool: Bash**

```
openspec instructions create --json; openspec list --json
```

**result**

```
{
  "root": {
    "path": "<lab>/wt-expiry",
    "source": "nearest"
  }
}
{
  "changes": [],
  "root": {
    "path": "<lab>/wt-expiry",
    "source": "nearest"
  }
}
```

**tool: Grep**

```
expir|30 ?days|maxAge|max_age|inactiv|session
```

**result**

```
.agents/skills/openspec-apply-change/SKILL.md:134:   - Tasks completed this session
.agents/skills/openspec-apply-change/SKILL.md:162:### Completed This Session
.agents/skills/openspec-explore/SKILL.md:266:                  |  Session  |
src/session.js:1:// Session policy for web-app. Mirrors the shared auth spec.
src/session.js:2:export const SESSION_IDLE_DAYS = 30;
src/session.js:4:export function isExpired(lastSeen, now = Date.now()) {
src/session.js:5:  return now - lastSeen > SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;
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

**tool: Bash**

```
ls -R openspec 2>/dev/null | head -30; cat openspec/config.yaml 2>/dev/null; ls; ls src test* 2>/dev/null; grep -rn "session\|SESSION" --include=*.js --include=*.md --include=*.json -il . 2>/dev/null | grep -v node_modules | grep -v .agents | grep -v .claude | head
```

**result**

```
changes
config.yaml
specs

openspec/changes:
archive

openspec/changes/archive:

openspec/specs:
schema: spec-driven
references:
  - team-specs
openspec
src
(eval):1: no matches found: test*
(eval):1: no matches found: --include=*.js
```

**tool: Bash**

```
cat openspec/config.yaml; ls -la openspec/specs; openspec store list --json; openspec context --json
```

**result**

```
schema: spec-driven
references:
  - team-specs
total 0
drwxr-xr-x@ 3 <user>  wheel   96 Dec  3 00:34 .
drwxr-xr-x@ 5 <user>  wheel  160 Dec  3 00:34 ..
-rw-r--r--@ 1 <user>  wheel    0 Dec  3 00:34 .gitkeep
{
  "stores": [
    {
      "id": "team-specs",
      "root": "<lab>/team-specs"
    }
  ],
  "status": []
}
{
  "root": {
    "path": "<lab>/wt-expiry",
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
```

The local project references a `team-specs` store, and `session.js` says it mirrors the shared auth spec. I'll read that spec.

**tool: Bash**

```
openspec list --specs --store team-specs --json; ls -R <lab>/team-specs | grep -v "^$" | head -40
```

**result**

```
This Bash command contains multiple operations. The following parts require approval: openspec list --specs --store team-specs --json; ls -R <lab>/team-specs, grep -v "^$"
```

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

I haven't created anything yet. The change needs a decision from you first.

The 30-day rule isn't only in this repo. It's the `Session expiry` requirement in the shared `auth` spec in the `team-specs` store, which describes itself as "Shared authentication behavior for every application." `src/session.js` (`SESSION_IDLE_DAYS = 30`) just mirrors it. Where the change lives depends on how far the 7 days should reach:

1. **Change the shared policy for all applications.** I'd create the change in `team-specs`. It would hold a MODIFIED delta on `auth` / `Session expiry` (30 → 7 days), and the web-app work would be a task that updates `SESSION_IDLE_DAYS`. This edits a store other teams' apps rely on, so I'd flag the impact on other apps in the proposal.
2. **Shorten it for web-app only.** I'd create the change in this repo. The shared spec still says 30 days, so the delta would be an app-specific override, such as a new `web-app` session spec. That would leave the code intentionally different from the shared spec.

I'd recommend option 1. The code comment says web-app is meant to follow the shared spec, and an override would create drift.

Two smaller points:
- I'll assume the 7 days of inactivity are measured from last activity, as today, and that existing sessions idle for more than 7 days expire immediately on rollout. Tell me if you want a grace period or migration instead.
- I found no tests or docs outside `src/session.js` that mention the 30-day value.

Which option do you want?

---

turns: 9, duration: 19s

