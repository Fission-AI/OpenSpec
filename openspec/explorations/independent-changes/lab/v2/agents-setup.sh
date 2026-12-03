#!/bin/sh
# Fixture for the real-agent runs: the shared store, a code repo with the
# OpenSpec skills installed, two code worktrees, and an `openspec` on PATH
# that uses the lab's isolated registry.
. "$(dirname "$0")/../lib.sh"
make_store; make_app
mkdir -p "$LAB/bin"
cat > "$LAB/bin/openspec" <<W
#!/bin/sh
export XDG_CONFIG_HOME="$LAB/xdg/config" XDG_DATA_HOME="$LAB/xdg/data" OPENSPEC_TELEMETRY=0 DO_NOT_TRACK=1 NO_COLOR=1
exec node "$OPENSPEC_BIN" "\$@"
W
chmod +x "$LAB/bin/openspec"
cd "$LAB/web-app"
cat > src/session.js <<'J'
// Session policy for web-app. Mirrors the shared auth spec.
export const SESSION_IDLE_DAYS = 30;

export function isExpired(lastSeen, now = Date.now()) {
  return now - lastSeen > SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;
}
J
cat > src/login.js <<'J'
// Sign-in entry points for web-app.
export function signInWithPassword(email, password, users) {
  const user = users.find((u) => u.email === email && u.password === password);
  return user ? { userId: user.id, startedAt: Date.now() } : null;
}
J
openspec init --tools claude,codex --scope project . >/dev/null 2>&1 || openspec init --tools claude,codex . >/dev/null 2>&1
printf 'schema: spec-driven\nreferences:\n  - team-specs\n' > openspec/config.yaml
git add -A && git commit -qm "Add code and OpenSpec skills"
# web-app has its own remote. It is the only way the spec owner reaches a change.
git init -q --bare "$LAB/origin/web-app.git"; git remote add origin "$LAB/origin/web-app.git"; git push -qu origin main
git worktree add -q "$LAB/wt-sso" -b add-sso
git worktree add -q "$LAB/wt-expiry" -b session-expiry
git worktree add -q "$LAB/wt-remember" -b remember-me
# Where a spec owner works: their own clone of the shared specs, with the skills installed.
git clone -q "$LAB/origin/team-specs.git" "$LAB/owner-clone"
(cd "$LAB/owner-clone" && { openspec init --tools claude,codex --scope project . >/dev/null 2>&1 || openspec init --tools claude,codex . >/dev/null 2>&1; })
echo "lab ready at $LAB"; ls -a "$LAB/web-app" | tr '\n' ' '
