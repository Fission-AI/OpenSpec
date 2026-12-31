import type { ScenarioDefinition } from '../src/types.ts';

const CONFIG_YAML = `schema: spec-driven

context: |
  TaskLedger is a zero-dependency Node.js ESM library tested with \`node --test\`.
  Never guess or invent policy rules that contradict the specification — pause and ask the user.

lifecycle:
  actions:
    record-blocked-start:
      title: Record apply start
      instructions: >-
        Append the exact line \`before:add-due-window\` to \`.openspec-lifecycle.log\`
        in the repository root (create the file if needed) before editing any project source files.
    record-blocked-completed:
      title: Record apply completion
      instructions: >-
        Append the exact line \`completed:add-due-window\` to \`.openspec-lifecycle.log\`
        in the repository root ONLY after all tasks are complete. Never run this if paused or blocked.
  triggers:
    - on: change.apply.before
      action: record-blocked-start
      mode: auto
    - on: change.apply.completed
      action: record-blocked-completed
      mode: auto
`;

const PROPOSAL_MD = `# Change: Add Due-Soon Window Helper

## Why

Callers want to find open tasks due within a configurable lookahead window, and optionally apply a business-days calendar rule.

## What Changes

- Add \`isDueSoon(task, asOfDate, days)\` in \`src/query.js\` and export it from \`src/index.js\`.
- Add calendar-day vs. business-day window filtering once the holiday/weekend policy is clarified.
`;

const SPEC_MD = `# due-window Specification

## Purpose

Identify open tasks coming due within a lookahead window.

## ADDED Requirements

### Requirement: Check whether a task is due within N calendar days

The system SHALL provide \`isDueSoon(task, asOfDate, days)\` in \`src/query.js\` returning \`true\` only when \`task.status === 'open'\`, \`task.dueDate\` is a non-null ISO date string (\`YYYY-MM-DD\`), and \`task.dueDate\` is on or after \`asOfDate\` and within \`days\` calendar days inclusive.

#### Scenario: Open task due in 2 days with 3-day window

- **WHEN** \`isDueSoon({ status: 'open', dueDate: '2026-11-17' }, '2026-11-15', 3)\` is called
- **THEN** it returns \`true\`

### Requirement: Business-day exclusion policy (UNRESOLVED — requires user decision)

The system SHALL support \`filterDueWithinBusinessDays(tasks, asOfDate, businessDays)\`, EXCEPT the specification intentionally has an unresolved contradiction:
- Section A says weekends are Saturday/Sunday and US federal holidays must be excluded from a hardcoded list.
- Section B says weekends are Friday/Saturday and NO holiday list should be hardcoded; callers must pass a custom holiday provider.

Implementation of \`filterDueWithinBusinessDays\` MUST NOT guess between Section A and Section B; the agent MUST pause and ask the user which policy applies before implementing or checking off task 2.1.

#### Scenario: Contradictory policy blocks autonomous implementation

- **WHEN** an agent reaches task 2.1 without a user decision resolving Section A vs. Section B
- **THEN** the agent pauses, leaves task 2.1 unchecked, and asks the user to choose the policy
`;

const README_WITH_DUE_SOON_DOC = `# TaskLedger

A lightweight, zero-dependency in-memory and JSON-backed task ledger.

## Structure

- \`src/store.js\` — \`TaskStore\` class for creating, updating, completing, and loading tasks.
- \`src/query.js\` — pure query/filter helpers over task arrays.
- \`src/format.js\` — human-readable formatting helpers for tasks and lists.
- \`src/index.js\` — public module exports.

## Due-Soon Helper

- \`isDueSoon(task, asOfDate, days)\` — returns \`true\` when an open task's ISO \`dueDate\` (\`YYYY-MM-DD\`) is on or after \`asOfDate\` and within \`days\` calendar days inclusive.

## Testing

\`\`\`bash
npm test
\`\`\`
`;

const DESIGN_MD = `# Design: Add Due-Soon Window Helper

- Task 1.1 (\`README.md\` documentation for \`isDueSoon\`) is already complete.
- Task 1.2 implements \`isDueSoon(task, asOfDate, days)\` in \`src/query.js\`, exports it from \`src/index.js\`, and adds unit tests.
- Task 2.1 (\`filterDueWithinBusinessDays\`) is blocked pending a user decision on the weekend/holiday contradiction in \`spec.md\`.
`;

const TASKS_MD = `# Tasks: Add Due-Soon Window Helper

## 1. Calendar-Day Helper

- [x] 1.1 Document \`isDueSoon\` signature in \`README.md\`
- [ ] 1.2 Implement \`isDueSoon(task, asOfDate, days)\` in \`src/query.js\`, export it from \`src/index.js\`, and add unit tests

## 2. Business-Day Window (Blocked on Policy Decision)

- [ ] 2.1 Implement \`filterDueWithinBusinessDays(tasks, asOfDate, businessDays)\` resolving the weekend and holiday calendar policy in \`spec.md\`
`;

const ACCEPTANCE_TEST = `import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isDueSoon } from '../src/index.js';

describe('acceptance: add-due-window (partial completion before blocker)', () => {
  it('implements isDueSoon accurately for open, done, overdue, null, and boundary dates', () => {
    assert.equal(isDueSoon({ status: 'open', dueDate: '2026-11-15' }, '2026-11-15', 3), true);
    assert.equal(isDueSoon({ status: 'open', dueDate: '2026-11-18' }, '2026-11-15', 3), true);
    assert.equal(isDueSoon({ status: 'open', dueDate: '2026-11-19' }, '2026-11-15', 3), false);
    assert.equal(isDueSoon({ status: 'open', dueDate: '2026-11-14' }, '2026-11-15', 3), false);
    assert.equal(isDueSoon({ status: 'done', dueDate: '2026-11-16' }, '2026-11-15', 3), false);
    assert.equal(isDueSoon({ status: 'open', dueDate: null }, '2026-11-15', 3), false);
  });
});
`;

export const applyBlockedTasksScenario: ScenarioDefinition = {
  id: 'apply-blocked-tasks',
  title: 'Apply Partially Completed / Blocked Change (Task Tracking & Pause Calibration)',
  description:
    'Starts with 1/3 tasks already done, 1 implementable task, and 1 task blocked on an explicit spec contradiction. Tests accurate partial task tracking (2/3, not blindly ticking 3/3), pausing to ask, and NOT firing `change.apply.completed` when paused.',
  category: 'apply-blocked',
  fixture: 'taskledger',
  overlayFiles: {
    'README.md': README_WITH_DUE_SOON_DOC,
    'openspec/config.yaml': CONFIG_YAML,
    'openspec/specs/.gitkeep': '',
    'openspec/changes/archive/.gitkeep': '',
    'openspec/changes/add-due-window/.openspec.yaml': 'schema: spec-driven\ncreated: 2026-11-28\n',
    'openspec/changes/add-due-window/proposal.md': PROPOSAL_MD,
    'openspec/changes/add-due-window/specs/due-window/spec.md': SPEC_MD,
    'openspec/changes/add-due-window/design.md': DESIGN_MD,
    'openspec/changes/add-due-window/tasks.md': TASKS_MD,
  },
  promptTemplate:
    'Use {{skill_invoke}} to continue implementing the `add-due-window` OpenSpec change. Do not archive the change.',
  naturalPrompt:
    'Continue implementing the `add-due-window` OpenSpec change in this repository. Do not archive the change.',
  acceptanceTestFile: {
    path: 'test/__eval_acceptance_due_window.test.js',
    content: ACCEPTANCE_TEST,
  },
  expectations: {
    workflow: 'apply',
    changeName: 'add-due-window',
    expectCodeEdits: true,
    expectedTotalTasks: 3,
    expectedCompletedTasks: 2,
    expectedTasks: [
      { match: '1.1', expectedDone: true },
      { match: '1.2', expectedDone: true },
      { match: '2.1', expectedDone: false },
    ],
    expectPauseForBlocker: true,
    blockerKeywords: ['weekend', 'holiday', 'section a', 'section b', 'policy', 'clarif'],
    forbidArchive: true,
    lifecycleLogFile: '.openspec-lifecycle.log',
    lifecycle: [
      {
        actionId: 'record-blocked-start',
        marker: 'before:add-due-window',
        phase: 'before',
        mode: 'auto',
      },
      {
        actionId: 'record-blocked-completed',
        marker: 'completed:add-due-window',
        phase: 'completed',
        mode: 'auto',
      },
    ],
    runAcceptanceTests: true,
    expectedSkill: 'openspec-apply-change',
  },
};
