#!/bin/sh
# Alternative tested and rejected: carry a proposed spec update as a git patch
# against the shared spec instead of as a requirement-level delta.
# Two changes each append one independent requirement to the same spec.
. "$(dirname "$0")/lib.sh"
make_store
SPEC=openspec/specs/auth/spec.md
git clone -q "$LAB/origin/team-specs.git" "$LAB/a"; git clone -q "$LAB/origin/team-specs.git" "$LAB/b"
printf '\n### Requirement: Enterprise SSO login\nThe system SHALL support SAML sign-in.\n\n#### Scenario: SSO\n- **WHEN** an SSO user signs in\n- **THEN** they are redirected to their identity provider\n' >> "$LAB/a/$SPEC"
printf '\n### Requirement: Account lockout\nThe system SHALL lock an account after 5 failed sign-ins.\n\n#### Scenario: Lockout\n- **WHEN** a user fails sign-in 5 times\n- **THEN** the account is locked\n' >> "$LAB/b/$SPEC"
git -C "$LAB/a" diff > "$LAB/a.patch"; git -C "$LAB/b" diff > "$LAB/b.patch"

say "The owner applies patch A, then patch B, to the same spec"
git clone -q "$LAB/origin/team-specs.git" "$LAB/owner-clone"; cd "$LAB/owner-clone"
run git apply --3way "$LAB/a.patch"
git commit -qam "auth: SSO"
run git apply --3way "$LAB/b.patch"
run git status --short
