import { describe, expect, it } from 'vitest';

import { YamlEditError, changeSettings } from '../../src/utils/edit-yaml.js';
import { serializeConfig } from '../../src/core/config-prompts.js';

const GENERATED = serializeConfig({ schema: 'spec-driven' });
const windows = (text: string) => text.replace(/\n/g, '\r\n');
const afterLast = (source: string, changes: Record<string, string | null>) =>
  changeSettings('config.yaml', source, changes, { add: 'after-last' });

describe.each<[string, (text: string) => string]>([
  ['LF', (text) => text],
  ['CRLF', windows],
])('adding a setting after the last one, with %s line endings', (_, eol) => {
  it('goes below the last setting and above the examples of a generated config', () => {
    const source = eol(GENERATED);
    const edited = afterLast(source, { skillsScope: 'skillsScope: project\n' });
    expect(edited).toBe(source.replace(eol('schema: spec-driven\n'), eol('schema: spec-driven\nskillsScope: project\n')));
    expect(edited.indexOf('skillsScope')).toBeLessThan(edited.indexOf('# Project context'));
  });

  it('goes after the last setting when there are several', () => {
    const source = eol('schema: tdd # default\ncontext: |\n  Hi\n\n# Examples\n#   rules: {}\n');
    expect(afterLast(source, { skillsScope: 'skillsScope: project\n' })).toBe(
      eol('schema: tdd # default\ncontext: |\n  Hi\nskillsScope: project\n\n# Examples\n#   rules: {}\n')
    );
  });

  it.each(['schema: tdd\n1: 2\n', 'notes: |+\n  text\n\n', 'notes: |+\n  text\n'])(
    'keeps the entire last setting in %s',
    (settings) => {
      expect(afterLast(eol(settings + '# Examples\n'), { a: 'a: 1\n' })).toBe(
        eol(settings + 'a: 1\n# Examples\n')
      );
    }
  );

  it.each(['LF', 'CRLF'])('preserves spaces and blank lines in a %s replacement block', (ending) => {
    const source = eol('notes: old\n# Examples\n');
    const replacement = 'notes: |+\n  text  \n\n';
    const notes = ending === 'CRLF' ? windows(replacement) : replacement;
    expect(afterLast(source, { notes })).toBe(eol(replacement + '# Examples\n'));
  });

  it('replaces an existing setting where it is', () => {
    const source = eol('schema: tdd\n\n# Examples\n');
    expect(afterLast(source, { schema: 'schema: bdd\n', other: 'other: 1\n' })).toBe(
      eol('schema: bdd\nother: 1\n\n# Examples\n')
    );
  });
});

describe('adding a setting after the last one', () => {
  it('starts a new line when the file has no newline at the end', () => {
    expect(afterLast('schema: tdd', { a: 'a: 1\n' })).toBe('schema: tdd\na: 1\n');
  });

  it('goes at the top of a file with no settings', () => {
    expect(afterLast('# Hi\n\n', { a: 'a: 1\n' })).toBe('# Hi\n\na: 1\n');
  });

  it('refuses a file in braces, with an error callers can catch', () => {
    expect(() => afterLast('{ schema: tdd }\n', { a: 'a: 1\n' })).toThrow(YamlEditError);
  });
});
