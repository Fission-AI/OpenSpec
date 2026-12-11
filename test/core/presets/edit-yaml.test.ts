import { describe, expect, it } from 'vitest';

import { changeSettings, settingText } from '../../../src/core/presets/edit-yaml.js';
import { PresetError } from '../../../src/core/presets/errors.js';

const CONFIG = `# Our config
schema: tdd   # the default

# What we build
context: |
  A long line that goes on and on and on and on and on and on and on and on and on and on and on.

# Rules
rules: # for agents
  tasks:
  - "Test first"   # always
  # more to come
# Actions
lifecycle:
  actions: {}

# The end
`;

const change = (source: string, changes: Record<string, string | null>) =>
  changeSettings('config.yaml', source, changes);
const windows = (text: string) => text.replace(/\n/g, '\r\n');

describe.each<[string, (text: string) => string]>([
  ['LF', (text) => text],
  ['CRLF', windows],
])('editing YAML files with %s line endings', (_, eol) => {
  const source = eol(CONFIG);

  it('finds the text of a setting', () => {
    const text = (key: string) => settingText('config.yaml', source, key);
    expect(text('schema')).toBe(eol('schema: tdd   # the default\n'));
    expect(text('rules')).toBe(
      eol('rules: # for agents\n  tasks:\n  - "Test first"   # always\n  # more to come\n')
    );
    expect(text('presets')).toBeNull();
  });

  it('adds a setting at the top, and changes nothing else', () => {
    expect(change(source, { presets: 'presets: []\n' })).toBe(eol('presets: []\n\n') + source);
  });

  it('adds a setting where it removes the first one', () => {
    expect(change(eol('schema: tdd\n\n# Rules\nrules: {}\n'), { schema: null, presets: 'presets: []\n' })).toBe(
      eol('presets: []\n\n# Rules\nrules: {}\n')
    );
  });

  it.each([
    ["a comment that's about the whole file", '# Our config\n# Ask Sam\n\n'],
    ['what YAML needs first', '# Ours\n%YAML 1.2\n---\n'],
    ['both', '--- # Start\n# Our config\n\n'],
    ['a byte order mark', '\uFEFF'],
  ])('adds a setting below %s', (_, start) => {
    expect(change(eol(`${start}# The default\nschema: tdd\n`), { presets: 'presets: []\n' })).toBe(
      eol(`${start}presets: []\n\n# The default\nschema: tdd\n`)
    );
  });

  it('replaces a setting, and changes nothing else', () => {
    expect(change(source, { rules: 'rules:\n  specs: [a]\n' })).toBe(
      source.replace(
        eol('rules: # for agents\n  tasks:\n  - "Test first"   # always\n  # more to come\n'),
        eol('rules:\n  specs: [a]\n')
      )
    );
  });

  it('removes settings, and changes nothing else', () => {
    expect(change(source, { schema: null, lifecycle: null, operations: null })).toBe(
      source
        .replace(eol('schema: tdd   # the default\n'), '')
        .replace(eol('lifecycle:\n  actions: {}\n'), '')
    );
  });

  it('leaves one blank line where a setting was', () => {
    const file = eol('context: hi\n\nschema: tdd\n\nrules: {}\n');
    expect(change(file, { schema: null })).toBe(eol('context: hi\n\nrules: {}\n'));
    expect(change(file, { context: null })).toBe(eol('schema: tdd\n\nrules: {}\n'));
  });
});

describe('editing YAML files', () => {
  it.each([
    ['an empty file', '', 'presets: []\n'],
    ['only comments', '# Hi\n', 'presets: []\n\n# Hi\n'],
    ['only a comment and a blank line', '# Hi\n\n', '# Hi\n\npresets: []\n'],
    ['no newline at the end', 'schema: tdd', 'presets: []\n\nschema: tdd'],
    ['a blank line at the start', '\nschema: tdd\n', 'presets: []\n\nschema: tdd\n'],
    ['an end marker', 'schema: tdd\n...\n', 'presets: []\n\nschema: tdd\n...\n'],
    ['text that keeps its blank lines', 'context: |+\n  Hi\n\n\n', 'presets: []\n\ncontext: |+\n  Hi\n\n\n'],
    ['an empty setting', 'presets:\nschema: tdd\n', 'presets: []\nschema: tdd\n'],
  ])('handles %s', (_, source, expected) => {
    expect(change(source, { presets: 'presets: []\n' })).toBe(expected);
  });

  it.each([
    ["isn't valid", 'schema: [tdd\n', { presets: 'presets: []\n' }],
    ['is in braces', '{ schema: tdd }\n', { presets: 'presets: []\n' }],
    ['is a list', '- schema\n', { presets: 'presets: []\n' }],
    ['has the same key twice', 'rules: {}\nrules: {}\n', { presets: 'presets: []\n' }],
    ['has the same key twice in a setting', 'rules:\n  a: []\n  a: []\n', { presets: 'presets: []\n' }],
    ['uses a removed setting elsewhere', 'rules: &a {}\nx: *a\n', { rules: null }],
  ])('refuses a file that %s', (_, source, changes) => {
    expect(() => change(source, changes)).toThrow(PresetError);
  });
});
