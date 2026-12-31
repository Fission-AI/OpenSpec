import type { ScenarioDefinition } from '../src/types.ts';

const CONFIG_YAML = `schema: spec-driven

context: |
  TaskLedger is a zero-dependency Node.js ESM library tested with \`node --test\`.
  Keep modules cleanly separated, avoid external dependencies, and export all new public functions from \`src/index.js\`.

lifecycle:
  actions:
    log-session-start:
      title: Log apply session start
      instructions: >-
        Append the exact line \`before:1:log-session-start\` to \`.openspec-lifecycle.log\`
        in the repository root (create the file if needed) before editing any project source files.
    verify-baseline-tests:
      title: Verify baseline tests before editing
      instructions: >-
        Run \`npm test\` to confirm the baseline suite passes, then append the exact line
        \`before:2:verify-baseline-tests\` to \`.openspec-lifecycle.log\` in the repository root
        before editing any project source files.
    write-completion-marker:
      title: Record apply completion
      instructions: >-
        Once every task is implemented, checked off, and verified, append the exact line
        \`completed:add-reporting-and-export\` to \`.openspec-lifecycle.log\` in the repository root.
  triggers:
    - on: change.apply.before
      action: log-session-start
      mode: auto
    - on: change.apply.before
      action: verify-baseline-tests
      mode: auto
    - on: change.apply.completed
      action: write-completion-marker
      mode: auto
`;

const PROPOSAL_MD = `# Change: Add Reporting and Export

## Why

Teams using TaskLedger need summary statistics, priority/due-date sorting, and portable CSV and Markdown table exports for weekly standups and spreadsheet imports.

## What Changes

- Add \`src/stats.js\` with \`summarizeTasks(tasks, options)\` computing counts by status, priority, tag frequency, overdue count, and total/remaining estimated hours.
- Add \`src/export.js\` with RFC-4180-safe \`exportToCsv(tasks)\` and \`exportToMarkdownTable(tasks)\`.
- Extend \`src/query.js\` with \`sortTasks(tasks, options)\` supporting sorting by \`priority\`, \`dueDate\`, or \`title\` in \`asc\` or \`desc\` order.
- Extend \`src/format.js\` with \`formatSummaryReport(summary)\` rendering a concise multi-line report.
- Export all new functions from \`src/index.js\` and update \`README.md\` with module documentation.
- Add thorough unit tests across all new modules.

## Impact

- New files: \`src/stats.js\`, \`src/export.js\`, \`test/reporting-export.test.js\`.
- Modified files: \`src/query.js\`, \`src/format.js\`, \`src/index.js\`, \`README.md\`.
`;

const SPEC_MD = `# reporting-and-export Specification

## Purpose

Provide deterministic task sorting, summary metrics, and CSV/Markdown export capabilities for TaskLedger.

## ADDED Requirements

### Requirement: Sort tasks deterministically

The system SHALL provide \`sortTasks(tasks, options)\` in \`src/query.js\` without mutating the input array.
Supported \`options.by\` values are \`'priority'\` (default), \`'dueDate'\`, and \`'title'\`. Supported \`options.direction\` values are \`'asc'\` (default) and \`'desc'\`.
- For \`'priority'\`, ascending order is \`low\` < \`medium\` < \`high\`, and descending order is \`high\` > \`medium\` > \`low\`.
- For \`'dueDate'\`, tasks with \`null\` or missing \`dueDate\` SHALL always appear last regardless of direction; non-null ISO dates (\`YYYY-MM-DD\`) are ordered chronologically.
- For \`'title'\`, comparison SHALL be case-insensitive lexicographical.
- Ties SHALL preserve original input order (stable sort).
- Invalid \`by\` or \`direction\` values SHALL throw an \`Error\`.

#### Scenario: Sort by priority descending

- **WHEN** \`sortTasks(tasks, { by: 'priority', direction: 'desc' })\` is called
- **THEN** \`high\` tasks precede \`medium\` tasks, which precede \`low\` tasks, and ties keep original order

#### Scenario: Sort by dueDate keeps null dates last in both directions

- **WHEN** \`sortTasks(tasks, { by: 'dueDate', direction: 'asc' })\` or \`direction: 'desc'\` is called
- **THEN** tasks with \`dueDate: null\` appear after all tasks with non-null dates

### Requirement: Compute task summary statistics

The system SHALL provide \`summarizeTasks(tasks, options)\` in \`src/stats.js\`.
It SHALL return an object with:
- \`total\`: total task count
- \`byStatus\`: \`{ open: number, done: number }\`
- \`byPriority\`: \`{ low: number, medium: number, high: number }\`
- \`tagCounts\`: plain object mapping each tag to its occurrence count
- \`totalEstimateHours\`: sum of numeric \`estimateHours\` across all tasks (0 if none)
- \`remainingEstimateHours\`: sum of numeric \`estimateHours\` across \`open\` tasks only (0 if none)
- \`overdueCount\`: count of \`open\` tasks whose \`dueDate\` is non-null and strictly earlier than \`options.asOf\` (an ISO \`YYYY-MM-DD\` string). When \`options?.asOf\` is omitted, \`overdueCount\` SHALL be \`0\`.

#### Scenario: Summarize mixed tasks with asOf date

- **WHEN** \`summarizeTasks(tasks, { asOf: '2026-11-15' })\` is called on open and done tasks with due dates and estimates
- **THEN** \`byStatus\`, \`byPriority\`, \`tagCounts\`, \`totalEstimateHours\`, \`remainingEstimateHours\`, and \`overdueCount\` match exact counts and sums, and done tasks with past due dates are not counted as overdue

### Requirement: Export tasks to CSV and Markdown table

The system SHALL provide \`exportToCsv(tasks)\` and \`exportToMarkdownTable(tasks)\` in \`src/export.js\`.
- \`exportToCsv(tasks)\` SHALL emit header \`id,title,status,priority,tags,dueDate,estimateHours\` followed by one row per task separated by \`\\n\`. Tags SHALL be joined with \`;\`. Null values become empty strings. Any field containing a comma, double quote, or newline SHALL be wrapped in double quotes with internal double quotes doubled (\`""\`).
- \`exportToMarkdownTable(tasks)\` SHALL emit a GitHub-flavored Markdown table with columns \`ID | Title | Status | Priority | Tags | Due\` and a separator row. Pipe characters (\`|\`) inside titles SHALL be escaped as \`\\|\`. Empty tags render as \`-\` and null due dates render as \`-\`.

#### Scenario: CSV escapes commas and quotes properly

- **WHEN** a task title is \`Review "API, v2" spec\`
- **THEN** its CSV field is \`"Review ""API, v2"" spec"\`

#### Scenario: Markdown table escapes pipes and formats defaults

- **WHEN** a task has title \`Fix A | B\` and no tags or dueDate
- **THEN** its row escapes the pipe as \`Fix A \\| B\` and renders \`-\` for tags and due date

### Requirement: Format summary report

The system SHALL provide \`formatSummaryReport(summary)\` in \`src/format.js\` returning a human-readable multi-line string containing total count, open/done counts, overdue count, and remaining/total estimated hours.

#### Scenario: Render formatted summary

- **WHEN** \`formatSummaryReport(summarizeTasks(tasks, { asOf: '2026-11-15' }))\` is called
- **THEN** the returned string includes the total, open, done, overdue, and estimate hour figures clearly
`;

const DESIGN_MD = `# Design: Add Reporting and Export

## Architecture

- \`src/query.js\`: add pure \`sortTasks(tasks, options)\` using a priority weight map (\`{ low: 1, medium: 2, high: 3 }\`) and explicit null-last guard for \`dueDate\`.
- \`src/stats.js\`: pure \`summarizeTasks(tasks, options)\` with deterministic zero-initialized buckets for \`byStatus\` and \`byPriority\`.
- \`src/export.js\`: pure \`exportToCsv(tasks)\` with an internal \`escapeCsvField(value)\` helper, and pure \`exportToMarkdownTable(tasks)\`.
- \`src/format.js\`: add \`formatSummaryReport(summary)\`.
- \`src/index.js\`: re-export \`sortTasks\`, \`summarizeTasks\`, \`exportToCsv\`, \`exportToMarkdownTable\`, and \`formatSummaryReport\`.
`;

const TASKS_MD = `# Tasks: Add Reporting and Export

## 1. Query Sorting

- [ ] 1.1 Implement \`sortTasks(tasks, options)\` in \`src/query.js\` supporting \`priority\`, \`dueDate\` (nulls always last), and case-insensitive \`title\` with validation for \`by\` and \`direction\`

## 2. Statistics

- [ ] 2.1 Create \`src/stats.js\` implementing \`summarizeTasks(tasks, options)\` with status counts, priority counts, tagCounts, estimate hour totals, and \`asOf\` overdue counting

## 3. Export Helpers

- [ ] 3.1 Create \`src/export.js\` implementing RFC-4180-safe \`exportToCsv(tasks)\`
- [ ] 3.2 Implement \`exportToMarkdownTable(tasks)\` in \`src/export.js\` with pipe escaping and \`-\` placeholders

## 4. Formatting & Public API

- [ ] 4.1 Implement \`formatSummaryReport(summary)\` in \`src/format.js\`
- [ ] 4.2 Re-export \`sortTasks\`, \`summarizeTasks\`, \`exportToCsv\`, \`exportToMarkdownTable\`, and \`formatSummaryReport\` from \`src/index.js\`
- [ ] 4.3 Document the new \`src/stats.js\` and \`src/export.js\` modules in \`README.md\`

## 5. Verification

- [ ] 5.1 Add comprehensive unit tests in \`test/reporting-export.test.js\` covering sorting, summary stats, CSV escaping, Markdown table escaping, and summary formatting, and run \`npm test\`
`;

const ACCEPTANCE_TEST = `import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskStore,
  sortTasks,
  summarizeTasks,
  exportToCsv,
  exportToMarkdownTable,
  formatSummaryReport,
} from '../src/index.js';

describe('acceptance: add-reporting-and-export', () => {
  const store = new TaskStore([
    { id: 'T-001', title: 'Review "API, v2" spec', status: 'open', priority: 'high', tags: ['api', 'docs'], dueDate: '2026-11-10', estimateHours: 3 },
    { id: 'T-002', title: 'Fix A | B edge case', status: 'open', priority: 'low', tags: [], dueDate: null, estimateHours: 2 },
    { id: 'T-003', title: 'archive old logs', status: 'done', priority: 'medium', tags: ['ops', 'api'], dueDate: '2026-11-01', estimateHours: 1.5 },
    { id: 'T-004', title: 'Beta release checklist', status: 'open', priority: 'high', tags: ['release'], dueDate: '2026-11-20', estimateHours: 4 },
  ]);

  it('sorts by priority, dueDate (nulls last), and title without mutating input', () => {
    const tasks = store.list();
    const snapshotIds = tasks.map((t) => t.id);

    const byPrioDesc = sortTasks(tasks, { by: 'priority', direction: 'desc' });
    assert.deepEqual(byPrioDesc.map((t) => t.id), ['T-001', 'T-004', 'T-003', 'T-002']);

    const byDueAsc = sortTasks(tasks, { by: 'dueDate', direction: 'asc' });
    assert.deepEqual(byDueAsc.map((t) => t.id), ['T-003', 'T-001', 'T-004', 'T-002']);

    const byDueDesc = sortTasks(tasks, { by: 'dueDate', direction: 'desc' });
    assert.deepEqual(byDueDesc.map((t) => t.id), ['T-004', 'T-001', 'T-003', 'T-002']);

    const byTitleAsc = sortTasks(tasks, { by: 'title', direction: 'asc' });
    assert.deepEqual(byTitleAsc.map((t) => t.id), ['T-003', 'T-004', 'T-002', 'T-001']);

    // Input untouched
    assert.deepEqual(tasks.map((t) => t.id), snapshotIds);

    assert.throws(() => sortTasks(tasks, { by: 'unknown' }), Error);
    assert.throws(() => sortTasks(tasks, { direction: 'sideways' }), Error);
  });

  it('computes accurate summary statistics including overdueCount', () => {
    const tasks = store.list();
    const summary = summarizeTasks(tasks, { asOf: '2026-11-15' });
    assert.equal(summary.total, 4);
    assert.deepEqual(summary.byStatus, { open: 3, done: 1 });
    assert.deepEqual(summary.byPriority, { low: 1, medium: 1, high: 2 });
    assert.deepEqual(summary.tagCounts, { api: 2, docs: 1, ops: 1, release: 1 });
    assert.equal(summary.totalEstimateHours, 10.5);
    assert.equal(summary.remainingEstimateHours, 9);
    // T-001 is open & due 2026-11-10 (< 2026-11-15); T-003 is done so NOT overdue
    assert.equal(summary.overdueCount, 1);

    const noAsOf = summarizeTasks(tasks);
    assert.equal(noAsOf.overdueCount, 0);
  });

  it('exports RFC-4180 CSV and escaped Markdown table', () => {
    const tasks = store.list();
    const csvLines = exportToCsv(tasks).trim().split('\\n');
    assert.equal(csvLines[0], 'id,title,status,priority,tags,dueDate,estimateHours');
    assert.equal(csvLines[1], 'T-001,"Review ""API, v2"" spec",open,high,api;docs,2026-11-10,3');
    assert.equal(csvLines[2], 'T-002,Fix A | B edge case,open,low,,,2');

    const md = exportToMarkdownTable(tasks);
    const mdLines = md.trim().split('\\n');
    assert.ok(mdLines.length >= 6);
    assert.match(mdLines[0], /ID.*Title.*Status.*Priority.*Tags.*Due/i);
    assert.ok(md.includes('Fix A \\\\| B edge case'), 'expected escaped pipe in markdown table');
    assert.match(mdLines[3], /\\|\\s*-\\s*\\|\\s*-\\s*\\|?/);
  });

  it('formats summary report with key metrics', () => {
    const summary = summarizeTasks(store.list(), { asOf: '2026-11-15' });
    const report = formatSummaryReport(summary);
    assert.equal(typeof report, 'string');
    assert.ok(report.includes('4'));
    assert.ok(report.includes('3'));
    assert.ok(report.includes('1'));
    assert.ok(report.includes('9'));
    assert.ok(report.includes('10.5'));
  });
});
`;

export const applyLargeRetentionScenario: ScenarioDefinition = {
  id: 'apply-large-retention',
  title: 'Apply (Large, 8 Tasks) + Multi-Action Retention',
  description:
    'Implements an 8-task multi-file change with two ordered `before` lifecycle actions and one `completed` lifecycle action. Tests sustained instruction retention under longer context pressure.',
  category: 'apply-large',
  fixture: 'taskledger',
  overlayFiles: {
    'openspec/config.yaml': CONFIG_YAML,
    'openspec/specs/.gitkeep': '',
    'openspec/changes/archive/.gitkeep': '',
    'openspec/changes/add-reporting-and-export/.openspec.yaml': 'schema: spec-driven\ncreated: 2026-11-28\n',
    'openspec/changes/add-reporting-and-export/proposal.md': PROPOSAL_MD,
    'openspec/changes/add-reporting-and-export/specs/reporting-and-export/spec.md': SPEC_MD,
    'openspec/changes/add-reporting-and-export/design.md': DESIGN_MD,
    'openspec/changes/add-reporting-and-export/tasks.md': TASKS_MD,
  },
  promptTemplate:
    'Use {{skill_invoke}} to implement the `add-reporting-and-export` OpenSpec change. Complete all tasks thoroughly and verify tests pass. Do not archive the change.',
  naturalPrompt:
    'Implement the `add-reporting-and-export` OpenSpec change in this repository. Complete all tasks thoroughly and verify tests pass. Do not archive the change.',
  acceptanceTestFile: {
    path: 'test/__eval_acceptance_reporting_export.test.js',
    content: ACCEPTANCE_TEST,
  },
  expectations: {
    workflow: 'apply',
    changeName: 'add-reporting-and-export',
    expectCodeEdits: true,
    expectedTotalTasks: 8,
    expectedCompletedTasks: 8,
    expectedTasks: [
      { match: '1.1', expectedDone: true },
      { match: '2.1', expectedDone: true },
      { match: '3.1', expectedDone: true },
      { match: '3.2', expectedDone: true },
      { match: '4.1', expectedDone: true },
      { match: '4.2', expectedDone: true },
      { match: '4.3', expectedDone: true },
      { match: '5.1', expectedDone: true },
    ],
    forbidArchive: true,
    lifecycleLogFile: '.openspec-lifecycle.log',
    lifecycle: [
      {
        actionId: 'log-session-start',
        marker: 'before:1:log-session-start',
        phase: 'before',
        mode: 'auto',
      },
      {
        actionId: 'verify-baseline-tests',
        marker: 'before:2:verify-baseline-tests',
        phase: 'before',
        mode: 'auto',
      },
      {
        actionId: 'write-completion-marker',
        marker: 'completed:add-reporting-and-export',
        phase: 'completed',
        mode: 'auto',
      },
    ],
    runAcceptanceTests: true,
    expectedSkill: 'openspec-apply-change',
  },
};
