import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs, realpathSync } from 'fs';
import path from 'path';
import os from 'os';
import {
  countTasksFromContent,
  formatTaskStatus,
  getTaskProgressForChange,
  getTaskProgressDetailForChange,
  parseTaskLines,
} from '../../src/utils/task-progress.js';
import { resolveArtifactOutputs } from '../../src/core/artifact-graph/index.js';

/**
 * #1202 — task progress is resolved through the tracked-tasks artifact's
 * `generates` glob (the same file-resolution `openspec status` uses), not a
 * fixed `changes/<name>/tasks.md` path.
 */
describe('getTaskProgressForChange (#1202 tracked-tasks resolution)', () => {
  let projectRoot: string;
  let changesDir: string;

  const GLOB_SCHEMA = [
    'name: glob-tasks',
    'version: 1',
    'description: tasks artifact uses a nested glob',
    'artifacts:',
    '  - id: proposal',
    '    generates: proposal.md',
    '    description: Proposal',
    '    template: proposal.md',
    '    requires: []',
    '  - id: tasks',
    '    generates: "**/tasks.md"',
    '    description: Nested tasks',
    '    template: tasks.md',
    '    requires: [proposal]',
    'apply:',
    '  requires: [tasks]',
    '  tracks: "**/tasks.md"',
    '',
  ].join('\n');

  beforeEach(async () => {
    projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-taskprogress-'));
    changesDir = path.join(projectRoot, 'openspec', 'changes');
    await fs.mkdir(changesDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(projectRoot, { recursive: true, force: true });
  });

  async function writeGlobSchema(): Promise<void> {
    const schemaDir = path.join(projectRoot, 'openspec', 'schemas', 'glob-tasks');
    await fs.mkdir(schemaDir, { recursive: true });
    await fs.writeFile(path.join(schemaDir, 'schema.yaml'), GLOB_SCHEMA, 'utf-8');
  }

  async function writeChange(name: string, files: Record<string, string>, schema = 'glob-tasks'): Promise<string> {
    const changeDir = path.join(changesDir, name);
    await fs.mkdir(changeDir, { recursive: true });
    if (schema) {
      await fs.writeFile(path.join(changeDir, '.openspec.yaml'), `schema: ${schema}\n`, 'utf-8');
    }
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(changeDir, rel);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, content, 'utf-8');
    }
    return changeDir;
  }

  it('aggregates checkboxes across nested tasks.md files matched by the glob', async () => {
    await writeGlobSchema();
    await writeChange('globchange', {
      'backend/tasks.md': '- [x] 1.1 a\n- [x] 1.2 b\n',
      'frontend/tasks.md': '- [x] 2.1 a\n- [ ] 2.2 b\n- [ ] 2.3 c\n',
    });

    const progress = await getTaskProgressForChange(changesDir, 'globchange', projectRoot);
    expect(progress).toEqual({ total: 5, completed: 3 });
  });

  it('resolves the same set of files status resolves (resolution-mechanism parity)', async () => {
    await writeGlobSchema();
    const changeDir = await writeChange('globchange', {
      'backend/tasks.md': '- [x] a\n- [x] b\n',
      'frontend/tasks.md': '- [x] a\n- [ ] b\n- [ ] c\n',
    });

    // `status` detects the tasks artifact via resolveArtifactOutputs(changeDir, generates).
    const statusFiles = resolveArtifactOutputs(changeDir, '**/tasks.md');
    expect(statusFiles).toHaveLength(2);

    // The helper's aggregate equals the checkbox sum over exactly those files.
    let total = 0;
    let completed = 0;
    for (const file of statusFiles) {
      const content = await fs.readFile(file, 'utf-8');
      total += (content.match(/^[-*]\s+\[[\sx]\]/gim) ?? []).length;
      completed += (content.match(/^[-*]\s+\[x\]/gim) ?? []).length;
    }
    const progress = await getTaskProgressForChange(changesDir, 'globchange', projectRoot);
    expect(progress).toEqual({ total, completed });
  });

  it('scopes resolution to the change dir (excludes archive/ and sibling changes)', async () => {
    await writeGlobSchema();
    await writeChange('target', { 'backend/tasks.md': '- [x] a\n- [ ] b\n' });
    // Decoys that must NOT be counted.
    await fs.mkdir(path.join(changesDir, 'archive', 'old'), { recursive: true });
    await fs.writeFile(path.join(changesDir, 'archive', 'old', 'tasks.md'), '- [x] x\n- [x] y\n', 'utf-8');
    await writeChange('sibling', { 'backend/tasks.md': '- [x] s1\n- [x] s2\n' });

    const progress = await getTaskProgressForChange(changesDir, 'target', projectRoot);
    expect(progress).toEqual({ total: 2, completed: 1 });
  });

  it('memoizes schema→glob resolution across changes via the shared cache (#205)', async () => {
    await writeGlobSchema();
    await writeChange('c1', { 'backend/tasks.md': '- [x] a\n' });
    await writeChange('c2', { 'backend/tasks.md': '- [ ] b\n' });

    const cache = new Map<string, string | undefined>();
    const d1 = await getTaskProgressDetailForChange(changesDir, 'c1', projectRoot, cache);
    // The schema→glob lookup is now cached under the resolved schema's folder.
    expect([...cache]).toEqual([
      [path.join(projectRoot, 'openspec', 'schemas', 'glob-tasks'), '**/tasks.md'],
    ]);
    expect(cache.size).toBe(1);

    // A second change on the same schema reuses the entry (no new key added),
    // and results are still correct.
    const d2 = await getTaskProgressDetailForChange(changesDir, 'c2', projectRoot, cache);
    expect(cache.size).toBe(1);
    expect(d1).toEqual({ total: 1, completed: 1, unreadable: [] });
    expect(d2).toEqual({ total: 1, completed: 0, unreadable: [] });
  });

  it('identifies the tracked artifact by apply.tracks even when it is not named "tasks"', async () => {
    const schemaDir = path.join(projectRoot, 'openspec', 'schemas', 'custom-track');
    await fs.mkdir(schemaDir, { recursive: true });
    await fs.writeFile(
      path.join(schemaDir, 'schema.yaml'),
      [
        'name: custom-track',
        'version: 1',
        'artifacts:',
        '  - id: proposal',
        '    generates: proposal.md',
        '    description: Proposal',
        '    template: proposal.md',
        '    requires: []',
        '  - id: checklist',
        '    generates: "work/*.md"',
        '    description: Work checklist',
        '    template: tasks.md',
        '    requires: [proposal]',
        'apply:',
        '  requires: [checklist]',
        '  tracks: "work/*.md"',
        '',
      ].join('\n'),
      'utf-8'
    );
    await writeChange('customchange', { 'work/a.md': '- [x] a\n- [ ] b\n' }, 'custom-track');

    const progress = await getTaskProgressForChange(changesDir, 'customchange', projectRoot);
    expect(progress).toEqual({ total: 2, completed: 1 });
  });

  it('falls back to a single top-level tasks.md when the schema cannot be resolved (no crash)', async () => {
    await writeChange('badschema', { 'tasks.md': '- [x] a\n- [ ] b\n' }, 'does-not-exist');

    const progress = await getTaskProgressForChange(changesDir, 'badschema', projectRoot);
    expect(progress).toEqual({ total: 2, completed: 1 });
  });

  it('counts a single top-level tasks.md unchanged under the default schema', async () => {
    // No project-local schema, no .openspec.yaml -> default spec-driven (tracks tasks.md).
    await writeChange('plain', { 'tasks.md': '- [x] a\n- [x] b\n- [ ] c\n' }, '');

    const progress = await getTaskProgressForChange(changesDir, 'plain', projectRoot);
    expect(progress).toEqual({ total: 3, completed: 2 });
  });

  it('reports zero tasks when no file matches the tracked glob', async () => {
    await writeGlobSchema();
    await writeChange('notasks', {}); // schema set, but no tasks.md anywhere

    const progress = await getTaskProgressForChange(changesDir, 'notasks', projectRoot);
    expect(progress).toEqual({ total: 0, completed: 0 });
  });

  it('counts indented sub-tasks, so a change with unfinished sub-tasks is not "Complete"', async () => {
    await writeChange(
      'nested',
      {
        'tasks.md': [
          '## 1. Implementation',
          '- [x] 1.1 Parent task',
          '  - [ ] 1.1.1 Unfinished sub-task',
          '    - [x] 1.1.1.1 Deeper sub-task',
          '- [x] 1.2 Second parent',
          '',
        ].join('\n'),
      },
      ''
    );

    const progress = await getTaskProgressForChange(changesDir, 'nested', projectRoot);
    expect(progress).toEqual({ total: 4, completed: 3 });
  });
});

describe('parseTaskLines', () => {
  it('reads bullet, checkbox state and description in document order', () => {
    const tasks = parseTaskLines('- [ ] 1.1 First\n* [x] 1.2 Second\n- [X] 1.3 Third\n');

    expect(tasks).toEqual([
      { done: false, description: '1.1 First' },
      { done: true, description: '1.2 Second' },
      { done: true, description: '1.3 Third' },
    ]);
  });

  it('includes sub-tasks at every indent depth, spaces or tabs', () => {
    const tasks = parseTaskLines(
      '- [x] 1.1 Parent\n  - [ ] 1.1.1 Child\n    - [ ] 1.1.1.1 Grandchild\n\t- [ ] 1.1.2 Tab child\n'
    );

    expect(tasks.map((task) => task.description)).toEqual([
      '1.1 Parent',
      '1.1.1 Child',
      '1.1.1.1 Grandchild',
      '1.1.2 Tab child',
    ]);
  });

  it('trims the description, including a trailing carriage return on CRLF files', () => {
    const tasks = parseTaskLines('- [ ] 1.1 First   \r\n  - [x] 1.1.1 Child\r\n');

    expect(tasks).toEqual([
      { done: false, description: '1.1 First' },
      { done: true, description: '1.1.1 Child' },
    ]);
  });

  it('keeps a checkbox with no description, which progress has always counted', () => {
    expect(parseTaskLines('- [ ]\n- [x]   \n')).toEqual([
      { done: false, description: '' },
      { done: true, description: '' },
    ]);
  });

  it('counts an empty checkbox as not done, rather than dropping it (#1761)', () => {
    // `- []` is a checkbox-like line that was lost the same silent way as
    // `- [~]`: neither numerator nor denominator, so archive stopped warning.
    expect(parseTaskLines('- [] 1.1 Open\n- [x] 1.2 Done\n')).toEqual([
      { done: false, description: '1.1 Open' },
      { done: true, description: '1.2 Done' },
    ]);
  });

  it('reads a padded tick as done, wherever the space sits (#1761)', () => {
    // `[ x]` is an affirmative tick, so honouring it cannot hide work the
    // author still considers open - the direction that matters. Before the fix
    // these lines were dropped entirely, which could hide either.
    const tasks = parseTaskLines('- [ x] 1.1 One\n- [x ] 1.2 Two\n- [ x ] 1.3 Three\n');

    expect(tasks.every((task) => task.done)).toBe(true);
    expect(tasks.map((task) => task.description)).toEqual(['1.1 One', '1.2 Two', '1.3 Three']);
  });

  it('counts an unrecognised marker as not done, rather than dropping it (#1761)', () => {
    const tasks = parseTaskLines(
      '- [x] 1.1 Done\n- [~] 1.2 Deferred\n- [-] 1.3 Cancelled\n- [?] 1.4 Unclear\n- [/] 1.5 Partial\n'
    );

    expect(tasks).toEqual([
      { done: true, description: '1.1 Done' },
      { done: false, description: '1.2 Deferred' },
      { done: false, description: '1.3 Cancelled' },
      { done: false, description: '1.4 Unclear' },
      { done: false, description: '1.5 Partial' },
    ]);
  });

  it('sees an unrecognised marker at every indent depth, and on CRLF files (#1761 + #1485)', () => {
    const tasks = parseTaskLines(
      '- [x] 1.1 Parent\r\n  - [~] 1.1.1 Deferred child\r\n\t- [-] 1.1.2 Tab child\r\n'
    );

    expect(tasks).toEqual([
      { done: true, description: '1.1 Parent' },
      { done: false, description: '1.1.1 Deferred child' },
      { done: false, description: '1.1.2 Tab child' },
    ]);
  });

  it('keeps multi-character brackets out, so link bullets are not phantom tasks (#1761)', () => {
    // The guard on the widened marker. `- [Some doc](./doc.md)` ends its
    // bracket with `(`, not a space, so a `[^\]]*` marker would match it and
    // turn every Markdown link list into unfinished work.
    const tasks = parseTaskLines(
      [
        '- [Some doc](./doc.md)',
        '- [Another](https://example.com) with trailing prose',
        '- [WIP] 1.1 Multi-character marker',
        '- [xx] 1.2 Two characters',
        '- [ ] 1.3 Only this one counts',
        '',
      ].join('\n')
    );

    expect(tasks).toEqual([{ done: false, description: '1.3 Only this one counts' }]);
  });

  it('keeps one-character link bullets out too (#1761)', () => {
    // The width guard alone does not cover these: a single-character link
    // label is one token, so `- [A](https://example.com)` and the reference
    // form `- [1][one]` matched the marker class and reported phantom work.
    // What excludes them is the separator: a checkbox is followed by its
    // description or by end of line, never by `(` or `[`.
    const tasks = parseTaskLines(
      [
        '- [A](https://example.com)',
        '- [1](./one)',
        '- [a][ref]',
        '- [x]1.1 No space after the box still counts',
        '- [ ] 1.2 Counts',
        '',
      ].join('\n')
    );

    expect(tasks).toEqual([
      { done: true, description: '1.1 No space after the box still counts' },
      { done: false, description: '1.2 Counts' },
    ]);
  });

  it('still counts an empty box followed by link syntax, as the strict pattern did (#1761)', () => {
    // The link guard must not tighten what the pre-#1761 pattern accepted:
    // `- [ ](...)` and `- [ ][...]` matched it as unfinished tasks, and a line
    // dropped here is one archive stops warning about.
    const tasks = parseTaskLines('- [ ](optional) 1.1 Open\n- [ ][ref] 1.2 Open\n');

    expect(tasks).toEqual([
      { done: false, description: '(optional) 1.1 Open' },
      { done: false, description: '[ref] 1.2 Open' },
    ]);
  });

  it('reads a link inside a task description as description, not as a marker (#1761)', () => {
    const tasks = parseTaskLines('- [ ] 1.1 See [the doc](./doc.md)\n');

    expect(tasks).toEqual([{ done: false, description: '1.1 See [the doc](./doc.md)' }]);
  });

  it('keeps unrecognised markers in the denominator, so progress cannot go up when work is deferred (#1761)', () => {
    // The reported failure: marking open items `[~]` moved them out of the
    // count instead of leaving them not-done, and the change read "✓ Complete".
    const open = ['- [x] 1.1 Done', '- [ ] 1.2 Open', '- [ ] 1.3 Open', ''].join('\n');
    const deferred = ['- [x] 1.1 Done', '- [~] 1.2 Deferred', '- [~] 1.3 Deferred', ''].join('\n');

    expect(countTasksFromContent(deferred)).toEqual(countTasksFromContent(open));
    expect(formatTaskStatus(countTasksFromContent(deferred))).toBe('1/3 tasks');
  });

  it('reproduces the reported ratio: 42 done, 17 deferred, none open (#1761)', () => {
    // The wild case: reported "✓ Complete" with seventeen items still open,
    // and 22/48 before those items were re-marked - the count moved the wrong
    // way when work was deferred.
    const lines = [
      ...Array.from({ length: 42 }, (_, i) => `- [x] 1.${i + 1} Done`),
      ...Array.from({ length: 17 }, (_, i) => `- [~] 2.${i + 1} Deferred`),
      '',
    ];

    const progress = countTasksFromContent(lines.join('\n'));

    expect(progress).toEqual({ total: 59, completed: 42 });
    expect(formatTaskStatus(progress)).toBe('42/59 tasks');
  });

  it('leaves non-checkbox lines, prose and headings alone', () => {
    const tasks = parseTaskLines(
      [
        '# Tasks',
        '## 1. Group',
        '- A plain bullet',
        '1. A numbered item',
        'Prose about [x] brackets.',
        '- [ ] 1.1 Only this one counts',
        '',
      ].join('\n')
    );

    expect(tasks.map((task) => task.description)).toEqual(['1.1 Only this one counts']);
  });

  describe('wrapped task text (#2227)', () => {
    it('joins indented continuation lines onto the task description', () => {
      const tasks = parseTaskLines(
        [
          '# Tasks',
          '## 1. Repro',
          '- [ ] 1.1 Implement the widget factory so it accepts a null config and',
          '      returns a default widget instead of throwing',
          '',
        ].join('\n')
      );

      expect(tasks).toEqual([
        {
          done: false,
          description:
            '1.1 Implement the widget factory so it accepts a null config and returns a default widget instead of throwing',
        },
      ]);
    });

    it('drops a trailing backslash hard break before joining', () => {
      expect(parseTaskLines('- [ ] 1.1 First half \\\n      second half\n')).toEqual([
        { done: false, description: '1.1 First half second half' },
      ]);
    });

    it('joins unindented (lazy) continuation lines and CRLF lines', () => {
      expect(parseTaskLines('- [x] 1.1 First half\r\nsecond half\r\n- [ ] 1.2 Next\r\n')).toEqual([
        { done: true, description: '1.1 First half second half' },
        { done: false, description: '1.2 Next' },
      ]);
    });

    it('stops at a blank line, heading, fence, quote, comment, rule or any list item', () => {
      const breaks = [
        '',
        '## 2. Next group',
        '```',
        '> quoted',
        '<!-- note -->',
        '---',
        '===',
        '<?xml version="1.0"?>',
        '- plain bullet',
        '  * nested bullet',
        '1. numbered item',
        '  - [ ] 1.1.1 Sub-task',
      ];

      for (const next of breaks) {
        const tasks = parseTaskLines(`- [ ] 1.1 Task\n${next}\n`);
        expect(tasks[0], JSON.stringify(next)).toEqual({ done: false, description: '1.1 Task' });
      }
    });

    it('continues through text that only looks like the start of a block', () => {
      // `#` without a space is not a heading, and `<` opens a block only as a
      // comment or declaration. Ending the task on either lost wrapped text.
      const continuations = ['      #2227 for details', '      <Widget> and its props', '      <= 5 ms'];

      for (const next of continuations) {
        expect(parseTaskLines(`- [ ] 1.1 Task\n${next}\n`)[0].description, next).toBe(
          `1.1 Task ${next.trim()}`
        );
      }
    });

    it('keeps an escaped trailing backslash, which is text and not a line break', () => {
      expect(parseTaskLines('- [ ] 1.1 Path ends in \\\\\n      next line\n')).toEqual([
        { done: false, description: '1.1 Path ends in \\\\ next line' },
      ]);
    });

    it('reads a bare checkbox whose text starts on the next line', () => {
      expect(parseTaskLines('- [ ]\n  1.1 Task text\n')).toEqual([
        { done: false, description: '1.1 Task text' },
      ]);
    });

    it('does not change task counts', () => {
      const content = [
        '- [x] 1.1 Wrapped done task that runs',
        '      onto a second line',
        '  - [ ] 1.1.1 Wrapped sub-task that runs',
        '        onto a second line',
        '- [ ] 1.2 Single line',
        '',
      ].join('\n');

      expect(countTasksFromContent(content)).toEqual({ total: 3, completed: 1 });
      expect(parseTaskLines(content).map((task) => task.description)).toEqual([
        '1.1 Wrapped done task that runs onto a second line',
        '1.1.1 Wrapped sub-task that runs onto a second line',
        '1.2 Single line',
      ]);
    });
  });

  describe('code fences (checkboxes inside them still count)', () => {
    it('counts a checkbox inside a fence, at any indent', () => {
      // Known limitation, unchanged for column-0 lines and extended to indented
      // ones by allowing leading whitespace: a fenced example counts as work.
      // The alternative - deciding which fences are real - loses genuine tasks
      // on unbalanced input, which silently disables archive's gate.
      const content = [
        '## 1. Work',
        '- [ ] 1.1 Real task',
        '',
        'Write tasks like this:',
        '',
        '   ```md',
        '   - [ ] 2.1 Example task',
        '   ```',
        '',
      ].join('\n');

      expect(countTasksFromContent(content)).toEqual({ total: 2, completed: 0 });
    });

    it('counts real work that follows an unterminated fence', () => {
      // One stray ``` must never hide the tasks after it.
      const content = ['- [x] 1.1 Done', '```bash', 'npm test', '- [ ] 2.1 Real work', ''].join(
        '\n'
      );

      expect(countTasksFromContent(content)).toEqual({ total: 2, completed: 1 });
    });

    it('counts a checklist whose file is wrapped in a single fence', () => {
      const content = ['```md', '- [ ] 1.1 Task one', '- [x] 1.2 Task two', '```', ''].join('\n');

      expect(countTasksFromContent(content)).toEqual({ total: 2, completed: 1 });
    });
  });
});

describe('countTasksFromContent', () => {
  it('counts every line the two previous patterns counted', () => {
    // The old patterns were /^[-*]\s+\[[\sx]\]/i (progress counting) and
    // /^[-*]\s*\[([ xX])\]\s*(.+)\s*$/ (apply list). Everything they matched
    // must still match, so no tasks.md can report less work than before.
    // `-[x]` (no space after the bullet) was matched only by the apply
    // pattern; it now counts toward progress too.
    const content = [
      '- [ ] 1.1 Space checkbox',
      '* [x] 1.2 Star bullet, done',
      '- [X] 1.3 Uppercase done',
      '- [\t] 1.4 Tab inside the brackets',
      '- [\u00A0] 1.5 Non-breaking space inside the brackets',
      '-[x] 1.6 No space after the bullet',
      '',
    ].join('\n');

    expect(countTasksFromContent(content)).toEqual({ total: 6, completed: 3 });
  });

  it('counts the checkbox shapes the strict marker class used to drop (#1761)', () => {
    // Everything here was invisible to progress and to archive's gate before
    // the marker widened; only `x`/`X` reads as done.
    const content = [
      '- [~] 1.1 Unrecognised marker',
      '- [-] 1.2 Another unrecognised marker',
      '- [] 1.3 Empty checkbox',
      '  - [?] 1.4 Indented, unrecognised',
      '- [ x] 1.5 Padded tick',
      '- [X ] 1.6 Padded uppercase tick',
      '',
    ].join('\n');

    expect(countTasksFromContent(content)).toEqual({ total: 6, completed: 2 });
  });
});

/**
 * #205 — `getTaskProgressDetailForChange` mirrors `getTaskProgressForChange`
 * but also reports task files that exist yet cannot be read, so a lint can fail
 * loudly instead of silently counting an unreadable file as "no tasks".
 */
describe('getTaskProgressDetailForChange (#205 unreadable reporting)', () => {
  let root: string;
  let changesDir: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-taskdetail-'));
    changesDir = path.join(root, 'openspec', 'changes');
    await fs.mkdir(changesDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('reports no unreadable files for a normal tasks.md and counts as before', async () => {
    const changeDir = path.join(changesDir, 'ok');
    await fs.mkdir(changeDir, { recursive: true });
    await fs.writeFile(path.join(changeDir, 'tasks.md'), '- [x] a\n- [ ] b\n', 'utf-8');

    const detail = await getTaskProgressDetailForChange(changesDir, 'ok', root);
    expect(detail).toEqual({ total: 2, completed: 1, unreadable: [] });
  });

  it('records a task file that exists but cannot be read (EISDIR)', async () => {
    // A tasks.md that is a directory yields a non-ENOENT read error on every
    // platform, standing in for a genuinely unreadable file.
    const badTasks = path.join(changesDir, 'bad', 'tasks.md');
    await fs.mkdir(badTasks, { recursive: true });

    const detail = await getTaskProgressDetailForChange(changesDir, 'bad', root);
    expect(detail.total).toBe(0);
    expect(detail.completed).toBe(0);
    expect(detail.unreadable).toHaveLength(1);
    // The reported path is the file that could not be read (both canonicalized
    // so a /var vs /private/var symlink difference does not fail the identity).
    expect(realpathSync.native(detail.unreadable[0])).toBe(
      realpathSync.native(badTasks)
    );
  });

  it('treats a missing tasks.md as zero tasks, not unreadable', async () => {
    await fs.mkdir(path.join(changesDir, 'empty'), { recursive: true });

    const detail = await getTaskProgressDetailForChange(changesDir, 'empty', root);
    expect(detail).toEqual({ total: 0, completed: 0, unreadable: [] });
  });
});
