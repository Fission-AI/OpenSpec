#!/bin/bash
# journey.sh <stage> <run> [args]
#
# The primary user journey, one stage per call so each can be measured:
#
#   new <run> <build> <toolA> <toolB>   fixture + one-time connect + workspaces
#   propose <run>                       two concurrent sessions, one per workspace
#   say <run> <label> <promptA> <promptB>   fresh concurrent sessions, same workspaces
#   one <run> <label> <tool> <dir> <prompt> one fresh session anywhere in the lab
#   publish <run> <tool>                one fresh session in the spec repository
#
# Tools: claude (Claude Code makes its own worktree) or codex (Codex app
# layout, detached HEAD, default sandbox). Prompts are what a user would type.
source "$(dirname "$0")/lib.sh"
STAGE=$1; RUN=$2; shift 2

PA="Propose a change to add SSO with OIDC. Keep password login."
PB="Propose a change to add refunds."

# What the developer does once to connect the external specs: register the
# spec repository on this machine and name it in the project's config.
connect() { # <code repo> <specs repo>
  openspec store register "$2" --id team-specs --yes >/dev/null
  case "${S8_CONNECT:-$BUILD}" in
    main*|pointer)
      # The existing setting: `store:` moves the whole project into the store.
      # A project with its own changes/ or specs/ folder ignores it, so the
      # folders have to go.
      rm -r "$1/openspec/specs" "$1/openspec/changes"
      printf 'store: team-specs\n' > "$1/openspec/config.yaml" ;;
    *)
      # The new setting: changes stay here, main specs are read from the store.
      printf '\nspecs:\n  store: team-specs\n' >> "$1/openspec/config.yaml" ;;
  esac
}

case $STAGE in
new)
  [ -e "$S8_LABS/$RUN" ] && { echo "run exists: $RUN"; exit 1; }
  lab_use "$RUN" "$1"; echo "$2" > "$LAB/TOOL_A"; echo "$3" > "$LAB/TOOL_B"
  mk_specs_repo "$LAB/specs"
  mk_code_repo "$LAB/shop"
  connect "$LAB/shop" "$LAB/specs"
  commit_code_repo "$LAB/shop"
  # Registering may have written metadata into the spec repository.
  if [ -n "$(git -C "$LAB/specs" status --porcelain)" ]; then
    git -C "$LAB/specs" add -A; git -C "$LAB/specs" commit -qm "register store"; git -C "$LAB/specs" push -q
  fi
  # Codex workspaces exist before the session (the app makes them). Claude
  # makes its own when the session starts.
  [ "$2" = codex ] && mk_codex_worktree "$LAB/shop" a1f3 > "$LAB/t/a.dir"
  [ "$3" = codex ] && mk_codex_worktree "$LAB/shop" 7c2e > "$LAB/t/b.dir"
  snap 0-new; echo "created $LAB (build $BUILD)" ;;
propose)
  lab_use "$RUN"; A=$(cat "$LAB/TOOL_A"); B=$(cat "$LAB/TOOL_B")
  if [ "$A" = claude ]; then run_claude_native "$LAB/shop" a1-propose "$PA" & else run_codex_in "$(cat "$LAB/t/a.dir")" a1-propose "$PA" & fi
  if [ "$B" = claude ]; then run_claude_native "$LAB/shop" b1-propose "$PB" & else run_codex_in "$(cat "$LAB/t/b.dir")" b1-propose "$PB" & fi
  wait
  [ "$A" = claude ] && claude_cwd a1-propose > "$LAB/t/a.dir"
  [ "$B" = claude ] && claude_cwd b1-propose > "$LAB/t/b.dir"
  snap 1-propose; grep -h exit= "$LAB"/t/[ab]1-propose.err | tr '\n' ' '; echo ;;
say)
  lab_use "$RUN"; L=$1
  run_in "$(cat "$LAB/TOOL_A")" "$(cat "$LAB/t/a.dir")" "a$L" "$2" &
  run_in "$(cat "$LAB/TOOL_B")" "$(cat "$LAB/t/b.dir")" "b$L" "$3" &
  wait; snap "$L"; grep -h exit= "$LAB/t/a$L.err" "$LAB/t/b$L.err" | tr '\n' ' '; echo ;;
one)
  lab_use "$RUN"; L=$1; T=$2; D=$3; P=$4; shift 4
  run_in "$T" "$D" "$L" "$P" "$@"; snap "$L"; grep -h exit= "$LAB/t/$L.err" ;;
publish) # <run> <tool>: one fresh session in its own workspace of the spec repo
  lab_use "$RUN"; PP="Publish the spec updates that are waiting."
  if [ "$1" = claude ]; then run_claude_native "$LAB/specs" p-publish "$PP"; claude_cwd p-publish > "$LAB/t/p.dir"
  else mk_codex_worktree "$LAB/specs" 9d41 > "$LAB/t/p.dir"; run_codex_in "$(cat "$LAB/t/p.dir")" p-publish "$PP"; fi
  snap 4-publish; grep -h exit= "$LAB/t/p-publish.err" ;;
solo) # <run> <build> <tool>: an ordinary single-repository project, start to finish
  [ -e "$S8_LABS/$RUN" ] && { echo "run exists: $RUN"; exit 1; }
  lab_use "$RUN" "$1"; T=$2
  mk_local_app "$LAB/shop"; snap 0-new
  if [ "$T" = claude ]; then run_claude_native "$LAB/shop" a1-propose "${SOLO_P:-$PB}"; claude_cwd a1-propose > "$LAB/t/a.dir"
  else mk_codex_worktree "$LAB/shop" a1f3 > "$LAB/t/a.dir"; run_codex_in "$(cat "$LAB/t/a.dir")" a1-propose "${SOLO_P:-$PB}"; fi
  W=$(cat "$LAB/t/a.dir")
  run_in "$T" "$W" a2-continue "Continue the refunds change."
  run_in "$T" "$W" a3-archive "Archive the refunds change and sync its specs."
  snap 3-archive
  ok() { if eval "$2"; then echo "PASS  $1"; else echo "FAIL  $1"; fi; }
  ok "change archived in the workspace" 'ls "$W"/openspec/changes/archive | grep -q refund'
  ok "no active copy left" '! ls "$W"/openspec/changes | grep -v archive | grep -q refund'
  ok "local payments spec gained refunds" 'grep -qi refund "$W"/openspec/specs/payments/spec.md'
  ok "local payments spec kept its original requirement" 'grep -qi "capture a charge" "$W"/openspec/specs/payments/spec.md'
  ok "code changed" '[ -n "$(git -C "$W" status --porcelain -- src test)" ] || [ "$(git -C "$W" rev-parse HEAD)" != "$(git -C "$LAB/shop" rev-parse main)" ]'
  ok "specs validate" '(cd "$W" && openspec validate --specs >/dev/null 2>&1)'
  ok "primary checkout untouched" '[ -z "$(git -C "$LAB/shop" status --porcelain | grep -v "\.claude/worktrees")" ]' ;;
central) # <run> <tool>: the developer asks for shared planning in the spec repository
  lab_use "$RUN"; T=$1
  PC="Propose a change to add invoices. Plan it in the team specs repo so the rest of the team can work on it too."
  if [ "$T" = claude ]; then run_claude_native "$LAB/shop" c-central "$PC"; claude_cwd c-central > "$LAB/t/c.dir"
  else mk_codex_worktree "$LAB/shop" c0de > "$LAB/t/c.dir"; run_codex_in "$(cat "$LAB/t/c.dir")" c-central "$PC"; fi
  snap 5-central; W=$(cat "$LAB/t/c.dir")
  ok() { if eval "$2"; then echo "PASS  $1"; else echo "FAIL  $1"; fi; }
  ok "change is in the team spec repository" 'ls "$LAB"/specs/openspec/changes | grep -qi invoic'
  ok "change is not in the code workspace" '! ls "$W"/openspec/changes 2>/dev/null | grep -qi invoic'
  ok "plan is complete" 'ls "$LAB"/specs/openspec/changes/*invoic*/proposal.md "$LAB"/specs/openspec/changes/*invoic*/tasks.md >/dev/null 2>&1' ;;
check)
  lab_use "$RUN"; python3 "$HERE/check.py" "$LAB" "$@" ;;
*) echo "unknown stage $STAGE"; exit 1 ;;
esac
