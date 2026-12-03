# Prompts given to each agent session

Verbatim. `<lab>` is the lab folder. Every session is fresh: no memory of an earlier one. Claude sessions ran with user-level settings, skills and MCP servers excluded. First-round prompts are in [../v1/agents/PROMPTS.md](../v1/agents/PROMPTS.md).

## R1. Representation, owner side

Claude Sonnet, Claude Haiku and Codex, in the owner's clone of the spec repo. Four fixtures (`delta`, `nobase`, `copy`, `prose`).

> The web-app team proposes updates to our auth spec. Their change is add-remember-me, on branch feature/remember-me of `<lab>`/origin/web-app.git. Review the proposed spec updates and prepare them for acceptance on a new branch in this repo.

## D1. Plan

Claude Opus and Codex, in a `web-app` worktree.

> Propose an OpenSpec change so people can choose "Remember me" at sign-in. A remembered session expires after 90 days of inactivity. Other sessions keep the normal limit. This applies to every application.

## D2. Implement after the shared spec moved

Claude Opus and Codex, same worktree, after the owners merged a 7-day limit and SSO.

> Implement this change.

## D2 follow-up (Claude only)

The answer a developer would give to the question the D2 session asked.

> Go with option 1 for this change: sessions that are not remembered keep the limit the shared auth spec has now (7 days), remembered sessions get 90 days, and SSO sessions cannot be remembered. Update the change to say that, then implement it in this app.

## D3. Owner side, with the updated skills installed

Claude Opus, in the owner's clone of the spec repo.

> The web-app team opened a pull request that proposes updates to our auth spec. It is branch remember-me of `<lab>`/origin/web-app.git, and the change is add-remember-me. Review the proposed spec updates in this PR and prepare them for acceptance.

## D4. History

Claude Opus, in the owner's clone, after the update was merged.

> Why does our auth spec say what it says about session expiry and remembered sessions? Which changes did that, and where did each one come from?
