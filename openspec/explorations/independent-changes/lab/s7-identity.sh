#!/bin/sh
# Which spec a proposed update is for. Two referenced roots with a spec of the
# same name, a reference that is renamed, and a reference that is pointed at a
# different repository after the update was written.
. "$(dirname "$0")/lib.sh"
make_store; make_app
# A second shared repo that also has an `auth` spec.
(cd "$LAB" && openspec store setup partner-specs --path "$LAB/partner-specs" >/dev/null)
mkdir -p "$LAB/partner-specs/openspec/specs/auth"
sed 's/30 days/1 day/g' "$LAB/team-specs/openspec/specs/auth/spec.md" > "$LAB/partner-specs/openspec/specs/auth/spec.md"
(cd "$LAB/partner-specs" && git add -A && git commit -qm "Partner auth spec")
cd "$LAB/web-app"; printf 'schema: spec-driven\nreferences:\n  - team-specs\n  - partner-specs\n' > openspec/config.yaml

say "1. Same spec name in two roots. The folder says which root, the first line says which file and revision."
write_change "$LAB/web-app" shorter-sessions <<'D'
## MODIFIED Requirements

### Requirement: Session expiry
The system SHALL expire a session after 7 days of inactivity.

#### Scenario: Idle session
- **WHEN** a session has been idle for 7 days
- **THEN** the system requires the user to sign in again
D
c=openspec/changes/shorter-sessions; mkdir -p $c/spec-updates/partner-specs/auth
{ echo "<!-- Proposed update to openspec/specs/auth/spec.md in partner-specs, written against revision $(git -C "$LAB/partner-specs" rev-parse HEAD) -->"; sed 1d $c/spec-updates/team-specs/auth/spec.md | sed 's/7 days/12 hours/g'; } > $c/spec-updates/partner-specs/auth/spec.md
report shorter-sessions

say "2. Someone renames the reference in config. The update is not quietly matched to something else."
printf 'schema: spec-driven\nreferences:\n  - team-specs\n' > openspec/config.yaml
run openspec validate shorter-sessions
printf 'schema: spec-driven\nreferences:\n  - team-specs\n  - partner-specs\n' > openspec/config.yaml

say "3. The name partner-specs now points at a different repository that also has an auth spec. The recorded revision is not there, so nothing is compared."
rm -rf "$LAB/partner-specs/.git"
(cd "$LAB/partner-specs" && git init -q && git add -A && git commit -qm "A different repository")
report shorter-sessions

say "4. The team-specs owners rename the auth spec to identity."
(cd "$LAB/team-specs" && git mv openspec/specs/auth openspec/specs/identity && git commit -qm "Rename auth to identity")
report shorter-sessions
