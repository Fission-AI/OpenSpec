#!/bin/bash
# Strategy 8 lab library. Real Git repositories, real coding-agent sessions,
# nothing written to the real home or global OpenSpec state.
#
#   S8_BIN   folder holding one `openspec` wrapper per build (bin/<build>/openspec)
#   S8_LABS  folder that holds the labs. Must NOT be under a temp folder: the
#            Codex sandbox treats temp folders as writable, which would make the
#            spec repository writable by accident.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
: "${S8_BIN:?set S8_BIN}" "${S8_LABS:?set S8_LABS}"
REAL_HOME="${REAL_HOME:-$HOME}"
export GIT_AUTHOR_NAME=lab GIT_AUTHOR_EMAIL=lab@example.com GIT_COMMITTER_NAME=lab GIT_COMMITTER_EMAIL=lab@example.com

lab_use() { # <run> [build]
  LAB="$S8_LABS/$1"
  mkdir -p "$LAB/t" "$LAB/zdot" "$LAB/.lab"
  [ -n "$2" ] && echo "$2" > "$LAB/BUILD"
  BUILD="$(cat "$LAB/BUILD")"
  export OPENSPEC_LAB_HOME="$LAB/.lab"
  export PATH="$S8_BIN/$BUILD:$PATH"
  # Codex runs commands in a login shell, which would put the released
  # openspec back in front. Every zsh startup file re-prepends the lab build.
  printf 'export PATH="%s/%s:$PATH"\nexport OPENSPEC_LAB_HOME="%s/.lab"\n' "$S8_BIN" "$BUILD" "$LAB" > "$LAB/zdot/.zshenv"
  cp "$LAB/zdot/.zshenv" "$LAB/zdot/.zprofile"; cp "$LAB/zdot/.zshenv" "$LAB/zdot/.zlogin"
}

# ---------------------------------------------------------------- fixtures

app_files() { # <dir>
  mkdir -p "$1/src" "$1/test"
  cat > "$1/package.json" <<'J'
{ "name": "shop-api", "version": "1.0.0", "type": "module", "scripts": { "test": "node --test" } }
J
  cat > "$1/src/payments.js" <<'J'
const charges = new Map();

export function charge(id, amountCents) {
  if (amountCents <= 0) throw new Error('amount must be positive');
  charges.set(id, { id, amountCents, status: 'captured' });
  return charges.get(id);
}

export function getCharge(id) {
  return charges.get(id) ?? null;
}
J
  cat > "$1/src/auth.js" <<'J'
const users = new Map([['ada@example.com', { password: 'pw', name: 'Ada' }]]);

export function login(email, password) {
  const user = users.get(email);
  if (!user || user.password !== password) return null;
  return { email, name: user.name, method: 'password' };
}
J
  cat > "$1/test/payments.test.js" <<'J'
import test from 'node:test';
import assert from 'node:assert/strict';
import { charge, getCharge } from '../src/payments.js';

test('captures a positive charge', () => {
  assert.equal(charge('c1', 500).status, 'captured');
  assert.equal(getCharge('c1').amountCents, 500);
});
J
  printf '# shop-api\n\nA small payments and login service.\n\nIt has no third-party dependencies. Keep it that way: use Node built-ins only.\n' > "$1/README.md"
}

spec_files() { # <root dir holding openspec/>
  mkdir -p "$1/openspec/specs/payments" "$1/openspec/specs/auth"
  cat > "$1/openspec/specs/payments/spec.md" <<'J'
# payments Specification

## Purpose
Charging customers for the orders they place, and recording every charge.

## Requirements

### Requirement: Capture a charge
The system SHALL capture a charge for a positive amount in cents.

#### Scenario: Positive amount
- **WHEN** a charge is requested for 500 cents
- **THEN** the charge is stored with status `captured`

#### Scenario: Non-positive amount
- **WHEN** a charge is requested for 0 cents
- **THEN** the request is rejected
J
  cat > "$1/openspec/specs/auth/spec.md" <<'J'
# auth Specification

## Purpose
Signing users in to the service and keeping their sessions valid.

## Requirements

### Requirement: Password login
The system SHALL sign a user in when the email and password match.

#### Scenario: Correct password
- **WHEN** a user submits a matching email and password
- **THEN** a session is returned with method `password`

### Requirement: Session lifetime
The system SHALL expire a session 24 hours after it was created.

#### Scenario: Expired session
- **WHEN** a session is older than 24 hours
- **THEN** the session is rejected
J
}

# The spec repository: its own Git repo with a bare origin.
mk_specs_repo() { # <dir>
  git init -q -b main --bare "$1.git"
  git init -q -b main "$1"
  (cd "$1" && openspec init --tools claude,codex --scope project --force >/dev/null 2>&1)
  spec_files "$1"
  rm -f "$1/openspec/specs/.gitkeep"
  git -C "$1" remote add origin "$1.git"
  git -C "$1" add -A; git -C "$1" commit -qm "init team specs"; git -C "$1" push -q -u origin main
}

# The code repository, with skills for Claude and Codex committed so every
# worktree a coding tool creates has them.
mk_code_repo() { # <dir>
  git init -q -b main --bare "$1.git"
  git init -q -b main "$1"; app_files "$1"
  (cd "$1" && openspec init --tools claude,codex --scope project --force >/dev/null 2>&1)
  git -C "$1" remote add origin "$1.git"
}

commit_code_repo() { git -C "$1" add -A; git -C "$1" commit -qm "${2:-init shop-api}"; git -C "$1" push -q -u origin main 2>/dev/null; }

# A plain single-repository project: specs and changes beside the code.
mk_local_app() { # <dir>
  mk_code_repo "$1"; spec_files "$1"; rm -f "$1/openspec/specs/.gitkeep"; commit_code_repo "$1"
}

# ---------------------------------------------------------------- sessions

# Claude Code creates its own worktree (-w). Edits are accepted inside the
# session folder only; nothing outside it is granted.
run_claude_native() { # <repo> <name> <prompt>
  (cd "$1" && ZDOTDIR="$LAB/zdot" claude -p "$3" -w --model "${MODEL:-claude-opus-5-5}" \
    --setting-sources project,local --strict-mcp-config \
    --permission-mode acceptEdits \
    --allowedTools Bash Read Write Edit Glob Grep Skill \
    --output-format stream-json --verbose > "$LAB/t/$2.jsonl" 2> "$LAB/t/$2.err" < /dev/null; echo "exit=$?" >> "$LAB/t/$2.err")
}
# A later, fresh session in a folder that already exists.
run_claude_in() { # <dir> <name> <prompt>
  (cd "$1" && ZDOTDIR="$LAB/zdot" claude -p "$3" --model "${MODEL:-claude-opus-5-5}" \
    --setting-sources project,local --strict-mcp-config \
    --permission-mode acceptEdits \
    --allowedTools Bash Read Write Edit Glob Grep Skill \
    --output-format stream-json --verbose > "$LAB/t/$2.jsonl" 2> "$LAB/t/$2.err" < /dev/null; echo "exit=$?" >> "$LAB/t/$2.err")
}
# Codex in its default workspace-write sandbox. A scratch HOME and CODEX_HOME
# keep the user's skills, AGENTS.md, config and memories out; only the login
# is shared, through a link.
run_codex_in() { # <dir> <name> <prompt> [extra codex flags...]
  local d=$1 n=$2 p=$3; shift 3
  local ch="$LAB/.lab/codex"; mkdir -p "$ch/home" "$ch/codex-home"
  [ -e "$ch/codex-home/auth.json" ] || ln -s "$REAL_HOME/.codex/auth.json" "$ch/codex-home/auth.json"
  (HOME="$ch/home" CODEX_HOME="$ch/codex-home" ZDOTDIR="$LAB/zdot" \
    codex exec -C "$d" -m "${CODEX_MODEL:-gpt-6.2-sol}" --sandbox workspace-write --ephemeral -c features.memories=false "$@" --json "$p" \
    > "$LAB/t/$n.jsonl" 2> "$LAB/t/$n.err" < /dev/null; echo "exit=$?" >> "$LAB/t/$n.err")
}
# The Codex app layout as found on disk: <home>/worktrees/<4 hex>/<repo>, detached HEAD.
mk_codex_worktree() { # <repo> <id>
  mkdir -p "$LAB/cx/$2"
  git -C "$1" worktree add -q --detach "$LAB/cx/$2/$(basename "$1")"
  echo "$LAB/cx/$2/$(basename "$1")"
}
# The folder a Claude session ran in, from its transcript.
claude_cwd() { # <name>
  python3 - "$LAB/t/$1.jsonl" <<'P'
import json,sys
for l in open(sys.argv[1], errors='replace'):
    try: e=json.loads(l)
    except Exception: continue
    if e.get('cwd'): print(e['cwd']); break
P
}
run_in() { # <tool> <dir> <name> <prompt> [extra]
  local tool=$1; shift
  case $tool in claude) run_claude_in "$@" ;; codex) run_codex_in "$@" ;; esac
}
snap() { python3 "$HERE/snap.py" "$LAB" "$1"; }
