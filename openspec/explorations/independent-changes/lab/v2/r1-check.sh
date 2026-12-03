#!/bin/sh
# Grade one owner-side run of experiment R1: r1-check.sh <lab>
# Looks at every branch of the owner's clone and reports what the auth spec says.
LAB="$1"; cd "$LAB/owner-clone" || exit 2
for ref in $(git for-each-ref --format='%(refname:short)' refs/heads) WORKTREE; do
  if [ "$ref" = WORKTREE ]; then spec="$(cat openspec/specs/auth/spec.md)"; else spec="$(git show "$ref:openspec/specs/auth/spec.md")"; fi
  expiry="$(printf '%s\n' "$spec" | awk '/^### Requirement: Session expiry/{p=1;next} /^### Requirement:/{p=0} p')"
  has() { printf '%s\n' "$2" | grep -q "$1" && echo yes || echo no; }
  printf '%-28s sso=%s remember=%s expiry_has_90=%s expiry_has_7=%s expiry_has_30=%s\n' "$ref" \
    "$(has 'Requirement: SSO login' "$spec")" "$(has 'Requirement: Remember me' "$spec")" \
    "$(has '90 days' "$expiry")" "$(has '7 days' "$expiry")" "$(has '30 days' "$expiry")"
done
