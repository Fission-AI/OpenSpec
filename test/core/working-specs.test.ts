import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readWorkingSpecs, newProjectSchema, CURRENT_SPEC_DRIVEN } from '../../src/core/working-specs.js';
import { applyWorkflowUpgrade, planWorkflowUpgrade } from '../../src/core/workflow-upgrade.js';
import { getPackageSchemasDir } from '../../src/core/artifact-graph/resolver.js';
import { parseSchema } from '../../src/core/artifact-graph/schema.js';

describe('working spec inputs', () => {
  let root: string;
  let config: string;
  let change: string;

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'working-specs-')));
    change = path.join(root, 'openspec', 'changes', 'new');
    config = path.join(root, 'openspec', 'config.yaml');
    await fs.mkdir(change, { recursive: true });
    await fs.writeFile(config, 'schema: spec-driven\n');
    await fs.writeFile(path.join(change, '.openspec.yaml'), 'schema: spec-driven@2\nskip_specs: true\n');
  });
  afterEach(async () => fs.rm(root, { recursive: true, force: true }));

  async function read(contents: string) {
    await fs.writeFile(path.join(change, 'proposal.md'), contents);
    return readWorkingSpecs(root, change);
  }

  it('reads unique IDs from the list, ignoring comments, examples and other sections', async () => {
    const folder = path.join(root, 'openspec', 'specs', 'identity', 'login');
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'spec.md'), 'login');
    const specs = await read([
      '~~~markdown', '## Specs', '- `sample`', '~~~',
      '## Specs', '<!--', '- `ignored`', '-->', '- `identity/login` Updated', '* `identity/login`',
      '## Impact', '- `other`',
    ].join('\r\n'));
    expect(specs?.issues).toEqual([]);
    expect(specs?.paths).toEqual([path.join(folder, 'spec.md')]);
  });

  it.each([
    '', '## Specs\n', '## Specs\n- login', '## Specs\nNone.\n- `login`', '## Specs\nNone.\n## Specs\nNone.',
    '## Specs\n- `/outside`', '## Specs\n- `something/../outside`', '## Specs\n- `c:\\windows`',
    '## Specs\n- `**`',
  ])('rejects ambiguous or unsafe lists (%j)', async input => {
    const specs = await read(input);
    expect(specs?.issues).toHaveLength(1);
    expect(specs?.paths).toEqual([]);
  });

  it('rejects links that resolve outside the selected specs directory', async () => {
    const specs = path.join(root, 'openspec', 'specs');
    await fs.mkdir(specs);
    await fs.writeFile(path.join(root, 'spec.md'), 'unrelated file');
    await fs.symlink(root, path.join(specs, 'alias'), 'junction');
    const result = await read('## Specs\n- `alias`');
    expect(result?.issues).toHaveLength(1);
    expect(result?.paths).toEqual([]);
  });

  it('preserves an override and never infers working specs from a schema name', async () => {
    const custom = path.join(root, 'openspec', 'schemas', CURRENT_SPEC_DRIVEN);
    await fs.mkdir(custom, { recursive: true });
    await fs.copyFile(path.join(getPackageSchemasDir(), 'spec-driven', 'schema.yaml'), path.join(custom, 'schema.yaml'));
    expect(newProjectSchema(root)).toBe('spec-driven');
    expect(await planWorkflowUpgrade(root)).toBeUndefined();
    expect(await read('## Specs\nNone.')).toBeUndefined();
  });

  it('rejects schemas with contradictory instructions', async () => {
    const delta = await fs.readFile(path.join(getPackageSchemasDir(), 'spec-driven', 'schema.yaml'), 'utf8');
    expect(() => parseSchema('workingSpecs: proposal\n' + delta)).toThrow('cannot be combined');
    const direct = await fs.readFile(path.join(getPackageSchemasDir(), CURRENT_SPEC_DRIVEN, 'schema.yaml'), 'utf8');
    expect(() => parseSchema(direct.replace('generates: proposal.md', 'generates: summary.md'))).toThrow('proposal artifact');
  });

  it('preserves existing config and changes if the project changes during the prompt', async () => {
    const offer = await planWorkflowUpgrade(root);
    expect(offer).toBeDefined();
    const original = 'schema: spec-driven\ncontext: Team edits\n';
    await fs.writeFile(config, original);
    await expect(applyWorkflowUpgrade(root, offer!)).rejects.toThrow('changed during the prompt');
    expect(await fs.readFile(config, 'utf8')).toBe(original);
    await fs.mkdir(path.join(root, 'openspec', 'changes', 'legacy'));
    expect(await planWorkflowUpgrade(root)).toBeUndefined();
  });

  it.each(['schema: custom', 'schema: spec-driven\nstore: shared', 'schema: spec-driven\npresets: {}'])(
    'leaves custom projects and stores alone (%j)', async content => {
      await fs.writeFile(config, content);
      expect(await planWorkflowUpgrade(root)).toBeUndefined();
    }
  );
});
