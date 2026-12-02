import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskStore,
  normalizeTags,
  filterByStatus,
  filterByPriority,
  searchByTitle,
  formatTaskLine,
  formatTaskList,
} from '../src/index.js';

describe('TaskStore', () => {
  it('adds, retrieves, and completes tasks', () => {
    const store = new TaskStore();
    const created = store.add({ title: 'Write spec', priority: 'high', tags: ['Docs', ' spec '] });
    assert.equal(created.id, 'T-001');
    assert.equal(created.status, 'open');
    assert.deepEqual(created.tags, ['docs', 'spec']);

    const done = store.complete('T-001');
    assert.equal(done.status, 'done');
    assert.equal(store.get('T-001').status, 'done');
  });

  it('rejects empty titles and invalid statuses', () => {
    const store = new TaskStore();
    assert.throws(() => store.add({ title: '   ' }), /title is required/i);
    assert.throws(() => store.add({ title: 'Bad', status: 'archived' }), /invalid status/i);
  });

  it('normalizes duplicate tags', () => {
    assert.deepEqual(normalizeTags(['API', 'api', ' Backend ', '']), ['api', 'backend']);
  });

  it('skips occupied IDs when generating new task IDs', () => {
    const store = new TaskStore([{ id: 'T-001', title: 'Preloaded' }]);
    const next = store.add({ title: 'Generated' });
    assert.equal(next.id, 'T-002');
    assert.throws(() => store.add({ id: 'T-001', title: 'Explicit dup' }), /duplicate task id/i);
  });
});

describe('query and format', () => {
  const store = new TaskStore([
    { title: 'Fix login bug', priority: 'high', tags: ['auth', 'bug'] },
    { title: 'Update readme', status: 'done', priority: 'low', tags: ['docs'] },
  ]);

  it('filters by status, priority, and title', () => {
    const all = store.list();
    assert.equal(filterByStatus(all, 'open').length, 1);
    assert.equal(filterByPriority(all, 'low').length, 1);
    assert.equal(searchByTitle(all, 'LOGIN').length, 1);
  });

  it('formats tasks cleanly', () => {
    const all = store.list();
    assert.equal(formatTaskLine(all[0]), '[ ] T-001 [high] Fix login bug (#auth #bug)');
    assert.equal(formatTaskList([]), 'No tasks.');
  });
});
