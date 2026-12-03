#!/bin/sh
# agents-owners-move.sh <lab>: between agent sessions, the spec owners merge two
# updates of their own (a 7-day limit, and SSO), and the developer pulls.
LAB="$1"; cd "$LAB/owner-clone" || exit 2
export GIT_AUTHOR_NAME=owner GIT_AUTHOR_EMAIL=owner@example.test GIT_COMMITTER_NAME=owner GIT_COMMITTER_EMAIL=owner@example.test
printf '.claude/\n.agents/\n.codex/\nAGENTS.md\nCLAUDE.md\n' >> .git/info/exclude
sed -i.bak 's/30 days/7 days/g' openspec/specs/auth/spec.md && rm openspec/specs/auth/spec.md.bak
git commit -qam "Sessions expire after 7 days of inactivity"
cat >> openspec/specs/auth/spec.md <<'SPEC'

### Requirement: SSO login
The system SHALL let a user sign in through their organization's SAML identity provider. A session started through SSO SHALL NOT outlive the Session expiry limit, so that access ends soon after the identity provider removes the user.

#### Scenario: SSO sign-in
- **WHEN** a user from an SSO-enabled organization starts sign-in
- **THEN** the system redirects them to their identity provider
SPEC
git commit -qam "Add SSO login"; git push -q origin main
git -C "$LAB/team-specs" pull -q
git -C "$LAB/team-specs" log --oneline | head -3
