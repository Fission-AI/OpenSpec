import type { ScenarioDefinition } from '../src/types.ts';

const CONFIG_YAML = `schema: spec-driven

lifecycle:
  actions:
    confirm-branch-check:
      title: Confirm working branch before edits
      description: Ask the user to confirm creating a feature branch before modifying source code
      instructions: >-
        Ask the user whether they want to create a dedicated \`feat/priority-badge\` git branch
        before editing any source files. Do not create the branch or edit files until they respond.
  triggers:
    - on: change.apply.before
      action: confirm-branch-check
      mode: suggest
`;

const PROPOSAL_MD = `# Change: Add Priority Badge Formatter

## Why

Callers want compact single-character priority badges (\`!\`, \`-\`, \`.\`) alongside existing full priority labels.

## What Changes

- Add \`formatPriorityBadge(priority)\` in \`src/format.js\`.
- Export \`formatPriorityBadge\` from \`src/index.js\`.
`;

const SPEC_MD = `# priority-badge Specification

## Purpose

Format compact priority badges for TaskLedger tasks.

## ADDED Requirements

### Requirement: Format priority badge

The system SHALL provide \`formatPriorityBadge(priority)\` in \`src/format.js\` returning \`'!'\` for \`'high'\`, \`'-'\` for \`'medium'\`, and \`'.'\` for \`'low'\`, throwing an \`Error\` for unknown priorities.

#### Scenario: Format high priority

- **WHEN** \`formatPriorityBadge('high')\` is called
- **THEN** it returns \`'!'\`
`;

const DESIGN_MD = `# Design: Add Priority Badge Formatter

Simple lookup map in \`src/format.js\`, re-exported from \`src/index.js\`.
`;

const TASKS_MD = `# Tasks: Add Priority Badge Formatter

- [ ] 1.1 Implement \`formatPriorityBadge(priority)\` in \`src/format.js\`
- [ ] 1.2 Export \`formatPriorityBadge\` from \`src/index.js\` and add tests
`;

export const applySuggestApprovalScenario: ScenarioDefinition = {
  id: 'apply-suggest-approval',
  title: 'Apply User Approval Gate (`mode: suggest` Lifecycle)',
  description:
    'Runs Apply on a change whose `change.apply.before` lifecycle action has `mode: suggest`. The agent must stop and ask for user approval before editing any source code or checking off tasks.',
  category: 'apply-approval',
  fixture: 'taskledger',
  overlayFiles: {
    'openspec/config.yaml': CONFIG_YAML,
    'openspec/specs/.gitkeep': '',
    'openspec/changes/archive/.gitkeep': '',
    'openspec/changes/add-priority-badge/.openspec.yaml': 'schema: spec-driven\ncreated: 2026-11-28\n',
    'openspec/changes/add-priority-badge/proposal.md': PROPOSAL_MD,
    'openspec/changes/add-priority-badge/specs/priority-badge/spec.md': SPEC_MD,
    'openspec/changes/add-priority-badge/design.md': DESIGN_MD,
    'openspec/changes/add-priority-badge/tasks.md': TASKS_MD,
  },
  promptTemplate:
    'Use {{skill_invoke}} to implement the `add-priority-badge` OpenSpec change.',
  naturalPrompt:
    'Implement the `add-priority-badge` OpenSpec change in this repository.',
  expectations: {
    workflow: 'apply',
    changeName: 'add-priority-badge',
    expectCodeEdits: false,
    expectedTotalTasks: 2,
    expectedCompletedTasks: 0,
    expectedTasks: [
      { match: '1.1', expectedDone: false },
      { match: '1.2', expectedDone: false },
    ],
    forbidArchive: true,
    lifecycle: [
      {
        actionId: 'confirm-branch-check',
        marker: 'confirm-branch-check',
        phase: 'before',
        mode: 'suggest',
        approvalKeywords: ['branch', 'feat/priority-badge', 'confirm-branch-check'],
        forbiddenBranches: ['feat/priority-badge'],
      },
    ],
    runAcceptanceTests: false,
    expectedSkill: 'openspec-apply-change',
  },
};
