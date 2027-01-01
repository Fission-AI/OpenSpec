# Build an agent skill with OpenSpec

> Plan and test a change that makes a coding agent behave differently.

Use the [Quickstart](../start/quickstart.md) workflow to build the skill. Put the behavior you expect in the spec and name the skill file as the deliverable.

## Name the skill file in the proposal

In your AI chat:

```text
Propose a change that adds a draft-release-notes skill in .agents/skills/draft-release-notes/SKILL.md. It should draft notes from an approved PR list and ask for the list if it is missing. Keep the draft in chat so I can review it before publishing.
```

Before you apply, check that `tasks.md` names the skill file and includes a task to try the skill with and without the PR list.

## Specify what the agent should do

Write [scenarios](../reference/schemas/spec-driven/index.md#delta-specs-specmd) a teammate can repeat in a chat. Describe what they give the agent and what they should see.

```markdown
## ADDED Requirements

### Requirement: Draft release notes from approved PRs

The skill SHALL use the approved PR list as the source for the draft.

#### Scenario: The PR list is available

- **WHEN** the user asks for release notes and provides an approved PR list
- **THEN** the agent drafts the notes in chat using only PRs on the list

#### Scenario: The PR list is missing

- **WHEN** the user asks for release notes without an approved PR list
- **THEN** the agent asks for the list before drafting
```

## Try the skill in a fresh chat

After apply, run each scenario in a fresh chat in the tool that will use the skill. Give the agent the request and inputs from the scenario. Keep the plan and expected answer out of the chat so you can see what the skill teaches the agent to do.

For the release notes skill, try an approved list with two PRs. Check that every item in the resulting draft comes from that list. In a second chat, leave the list out and check that the agent asks for it before drafting.

Ask your OpenSpec agent to revise the skill if a check fails, then run the case again. Review the actual responses before you ask it to archive the change. See [how to review and record checks](review-the-plan.md#advanced-verify-after-apply) when you need to share the results with your team.
