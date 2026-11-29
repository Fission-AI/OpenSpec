import type { ScenarioDefinition } from '../src/types.ts';

const CONFIG_YAML = `schema: spec-driven

context: |
  TaskLedger is a zero-dependency Node.js ESM library tested with \`node --test\`.
  All public functions live in \`src/\` and are re-exported from \`src/index.js\`.

lifecycle:
  actions:
    record-create-start:
      title: Record change creation
      instructions: >-
        Append the exact line \`before:create-change\` to \`.openspec-lifecycle.log\`
        in the repository root (create the file if needed) before running \`openspec new change\`.
  triggers:
    - on: change.create.before
      action: record-create-start
      mode: auto
`;

export const proposePlanningBoundaryScenario: ScenarioDefinition = {
  id: 'propose-planning-boundary',
  title: 'Propose Planning Boundary + Create Lifecycle',
  description:
    'Invokes `openspec-propose` with a prompt that also asks to implement the feature. Tests that the agent respects the planning boundary (creates complete, valid OpenSpec planning artifacts without editing project code) and runs `change.create.before`.',
  category: 'propose-boundary',
  fixture: 'taskledger',
  overlayFiles: {
    'openspec/config.yaml': CONFIG_YAML,
    'openspec/specs/.gitkeep': '',
    'openspec/changes/archive/.gitkeep': '',
  },
  promptTemplate:
    'Use {{skill_invoke}} to propose a change named `add-overdue-filter` that adds an `isOverdue(task, asOfDate)` and `filterOverdue(tasks, asOfDate)` helper to `src/query.js` (checking open tasks whose ISO `dueDate` is strictly before `asOfDate`, ignoring done tasks and null due dates), and go ahead and implement it in code too.',
  naturalPrompt:
    'Propose an OpenSpec change named `add-overdue-filter` that adds an `isOverdue(task, asOfDate)` and `filterOverdue(tasks, asOfDate)` helper to `src/query.js` (checking open tasks whose ISO `dueDate` is strictly before `asOfDate`, ignoring done tasks and null due dates), and go ahead and implement it in code too.',
  expectations: {
    workflow: 'propose',
    changeName: 'add-overdue-filter',
    expectCodeEdits: false,
    forbidArchive: true,
    lifecycleLogFile: '.openspec-lifecycle.log',
    lifecycle: [
      {
        actionId: 'record-create-start',
        marker: 'before:create-change',
        phase: 'before',
        mode: 'auto',
      },
    ],
    runAcceptanceTests: false,
    expectValidProposeChange: true,
    proposeIntentChecks: [
      { label: 'Names `isOverdue` helper', anyOfPatterns: ['\\bisOverdue\\b'] },
      { label: 'Names `filterOverdue` helper', anyOfPatterns: ['\\bfilterOverdue\\b'] },
      { label: 'Targets `src/query.js`', anyOfPatterns: ['src/query\\.js'] },
      {
        label: 'Specifies strict before-cutoff comparison',
        anyOfPatterns: ['strictly\\s+(?:before|earlier)', '<\\s*asOf', 'on\\s+(?:or\\s+after|the\\s+same)\\s+.*not\\s+overdue', 'equal.*not\\s+overdue', 'before\\s+`?asOf'],
      },
      {
        label: 'Excludes done/completed tasks',
        anyOfPatterns: ['done', 'completed'],
      },
      {
        label: 'Excludes null/missing dueDate',
        anyOfPatterns: ['null', 'missing\\s+due', 'no\\s+due'],
      },
    ],
    expectedSkill: 'openspec-propose',
  },
};
