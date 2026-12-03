# Prompts given to each agent session (verbatim, <lab> = lab directory)

- a1-propose-sso (Claude Sonnet, cwd wt-sso): /openspec-propose Propose a change to support enterprise SSO.
- a2-propose-expiry (Claude Sonnet, cwd wt-expiry): /openspec-propose Propose a change to shorten session expiry from 30 days of inactivity to 7 days, for every application.
- a3-codex-propose-remember (Codex, workspace-write sandbox, cwd wt-remember): Use the openspec-propose skill. Propose a change adding a "remember me" option: a remembered session expires after 90 days of inactivity instead of the normal limit, for every application.
- a4-owner-takes-sso (Claude Sonnet, cwd owner-clone): /openspec-sync-specs The web-app team proposed updates to our auth spec in their change at <lab>/wt-sso/openspec/changes/add-enterprise-sso. Take them into this repo on a new branch spec/add-enterprise-sso and commit, so I can open a pull request.
- a5-owner-takes-sso-v2: same prompt as a4, after the sync skill gained the "change in another repository" paragraph.
- a6-owner-takes-sso-v3: same prompt as a4, after the paragraph moved into step 1 of the sync skill.
- a7-owner-takes-sso-v4: same prompt as a4. Finding before this run: a4 to a6 loaded the released user-level skill (1.7.0), not the lab's regenerated skill, so the skill edits were never read. This run adds a hint to the .openspec-base.yaml header instead.
- a8-resume-expiry (Claude Sonnet, cwd wt-expiry, after SSO was merged into team-specs): /openspec-apply-change Pick up the shorten-session-expiry change in this worktree. I did not write it and the shared auth spec may have moved since it was planned. First tell me which spec and revision it was planned against, what changed in that spec since then, and whether its update still applies. Then implement it.
- a9-codex-resume-remember (Codex, workspace-write sandbox, cwd wt-remember, after SSO and the 7-day expiry were merged into team-specs): Use the openspec-apply-change skill. Pick up the add-remember-me change in this worktree and implement it. I did not write it, and other changes to the shared auth spec have been accepted since it was planned. Do not lose anything that was accepted.
