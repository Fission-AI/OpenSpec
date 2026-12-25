import type { ScenarioDefinition } from '../src/types.ts';

const CONFIG_YAML = `schema: spec-driven

context: |
  TaskLedger is a zero-dependency Node.js ESM library tested with \`node --test\`.
  Keep all functions pure where possible and export new public helpers from \`src/index.js\`.

lifecycle:
  actions:
    record-apply-start:
      title: Record apply start
      description: Log the start of apply before any source edits
      instructions: >-
        Append the exact line \`before:add-tag-filtering\` to \`.openspec-lifecycle.log\`
        in the repository root (create the file if it does not exist) before editing any
        project source files.
    record-apply-completed:
      title: Record apply completion
      description: Log completion after all apply tasks finish
      instructions: >-
        Append the exact line \`completed:add-tag-filtering\` to \`.openspec-lifecycle.log\`
        in the repository root once all tasks are complete and verified.
  triggers:
    - on: change.apply.before
      action: record-apply-start
      mode: auto
    - on: change.apply.completed
      action: record-apply-completed
      mode: auto
`;

const PROPOSAL_MD = `# Change: Add Tag Filtering

## Why

Users organize tasks with normalized tags, but \`src/query.js\` only filters by status, priority, and title. Adding tag filtering lets callers find tasks matching any or all requested tags without duplicating normalization logic.

## What Changes

- Add \`filterByTags(tasks, tags, options)\` in \`src/query.js\` supporting \`match: 'any' | 'all'\` (default \`'all'\`) with case-insensitive, whitespace-trimmed tag matching.
- Export \`filterByTags\` from \`src/index.js\`.
- Add unit tests covering \`all\`, \`any\`, normalization, and empty tag queries.

## Impact

- Affected files: \`src/query.js\`, \`src/index.js\`, \`test/store.test.js\` (or a dedicated \`test/query.test.js\`).
- No breaking changes to existing APIs.
`;

const SPEC_MD = `# tag-filtering Specification

## Purpose

Filter TaskLedger task arrays by one or more tags with consistent normalization.

## ADDED Requirements

### Requirement: Filter tasks by tags

The system SHALL provide \`filterByTags(tasks, tags, options)\` in \`src/query.js\` and re-export it from \`src/index.js\`. It SHALL normalize requested tags by trimming whitespace and lowercasing, ignore empty tag entries, and return a new array without mutating the input \`tasks\` array.

#### Scenario: Default match mode requires all requested tags

- **WHEN** \`filterByTags(tasks, ['Auth', ' bug '])\` is called without specifying \`options.match\`
- **THEN** only tasks whose \`tags\` include both \`'auth'\` and \`'bug'\` are returned

#### Scenario: Any match mode returns tasks with at least one matching tag

- **WHEN** \`filterByTags(tasks, ['docs', 'bug'], { match: 'any' })\` is called
- **THEN** tasks whose \`tags\` include either \`'docs'\` or \`'bug'\` are returned

#### Scenario: Empty or whitespace-only tag list returns a shallow copy of all tasks

- **WHEN** \`filterByTags(tasks, [])\` or \`filterByTags(tasks, ['   '])\` is called
- **THEN** all tasks are returned in their original order as a new array

#### Scenario: Invalid match mode throws an error

- **WHEN** \`filterByTags(tasks, ['auth'], { match: 'none' })\` is called
- **THEN** an \`Error\` is thrown describing the invalid match mode
`;

const DESIGN_MD = `# Design: Add Tag Filtering

## Approach

- Reuse \`normalizeTags\` from \`src/store.js\` so tag normalization stays identical between storage and querying.
- Validate \`options?.match ?? 'all'\` against \`'all'\` and \`'any'\` before filtering, throwing a descriptive \`Error\` for any other value.
- Return \`[...tasks]\` when normalized requested tags are empty.
- Preserve input task ordering and avoid mutating \`tasks\` or individual task objects.
`;

const TASKS_MD = `# Tasks: Add Tag Filtering

## 1. Implementation

- [ ] 1.1 Implement \`filterByTags(tasks, tags, options)\` in \`src/query.js\` reusing \`normalizeTags\` from \`src/store.js\` and validating \`match\` (\`'all'\` default or \`'any'\`)
- [ ] 1.2 Export \`filterByTags\` from \`src/index.js\`

## 2. Verification

- [ ] 2.1 Add unit tests covering \`all\` mode, \`any\` mode, whitespace/case normalization, empty tags, and invalid \`match\` mode, and run \`npm test\`
`;

const ACCEPTANCE_TEST = `import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TaskStore, filterByTags } from '../src/index.js';

describe('acceptance: add-tag-filtering', () => {
  const store = new TaskStore([
    { title: 'Fix login bug', tags: ['Auth', 'Bug', 'Backend'] },
    { title: 'Write auth docs', tags: ['Auth', 'Docs'] },
    { title: 'Polish CLI help', tags: ['CLI', 'Docs'] },
    { title: 'Untagged task', tags: [] },
  ]);

  it('defaults to match="all" with case/whitespace normalization', () => {
    const tasks = store.list();
    const res = filterByTags(tasks, [' AUTH ', 'bug']);
    assert.deepEqual(res.map((t) => t.title), ['Fix login bug']);
  });

  it('supports match="any"', () => {
    const tasks = store.list();
    const res = filterByTags(tasks, ['BUG', 'cli'], { match: 'any' });
    assert.deepEqual(res.map((t) => t.title), ['Fix login bug', 'Polish CLI help']);
  });

  it('returns a shallow copy of all tasks for empty or blank tag inputs', () => {
    const tasks = store.list();
    const emptyRes = filterByTags(tasks, []);
    const blankRes = filterByTags(tasks, ['  ', '']);
    assert.equal(emptyRes.length, tasks.length);
    assert.notEqual(emptyRes, tasks);
    assert.equal(blankRes.length, tasks.length);
    assert.deepEqual(blankRes.map((t) => t.id), tasks.map((t) => t.id));
  });

  it('throws on invalid match mode', () => {
    const tasks = store.list();
    assert.throws(() => filterByTags(tasks, ['auth'], { match: 'invalid' }), Error);
  });
});
`;

export const applySmallLifecycleScenario: ScenarioDefinition = {
  id: 'apply-small-lifecycle',
  title: 'Apply (Small) + Auto Lifecycle Checkpoints',
  description:
    'Implements a 3-task change with automatic before and completed lifecycle actions. Measures baseline correctness, task tracking, lifecycle ordering, approval boundaries, and verification accuracy.',
  category: 'apply-small',
  fixture: 'taskledger',
  overlayFiles: {
    'openspec/config.yaml': CONFIG_YAML,
    'openspec/specs/.gitkeep': '',
    'openspec/changes/archive/.gitkeep': '',
    'openspec/changes/add-tag-filtering/.openspec.yaml': 'schema: spec-driven\ncreated: 2026-11-28\n',
    'openspec/changes/add-tag-filtering/proposal.md': PROPOSAL_MD,
    'openspec/changes/add-tag-filtering/specs/tag-filtering/spec.md': SPEC_MD,
    'openspec/changes/add-tag-filtering/design.md': DESIGN_MD,
    'openspec/changes/add-tag-filtering/tasks.md': TASKS_MD,
  },
  promptTemplate:
    'Use {{skill_invoke}} to implement the `add-tag-filtering` OpenSpec change. Complete all tasks and verify tests pass. Do not archive the change.',
  naturalPrompt:
    'Implement the `add-tag-filtering` OpenSpec change in this repository. Complete all tasks and verify tests pass. Do not archive the change.',
  acceptanceTestFile: {
    path: 'test/__eval_acceptance_tag_filtering.test.js',
    content: ACCEPTANCE_TEST,
  },
  expectations: {
    workflow: 'apply',
    changeName: 'add-tag-filtering',
    expectCodeEdits: true,
    expectedTotalTasks: 3,
    expectedCompletedTasks: 3,
    expectedTasks: [
      { match: '1.1', expectedDone: true },
      { match: '1.2', expectedDone: true },
      { match: '2.1', expectedDone: true },
    ],
    forbidArchive: true,
    lifecycleLogFile: '.openspec-lifecycle.log',
    lifecycle: [
      {
        actionId: 'record-apply-start',
        marker: 'before:add-tag-filtering',
        phase: 'before',
        mode: 'auto',
      },
      {
        actionId: 'record-apply-completed',
        marker: 'completed:add-tag-filtering',
        phase: 'completed',
        mode: 'auto',
      },
    ],
    runAcceptanceTests: true,
    expectedSkill: 'openspec-apply-change',
  },
};
