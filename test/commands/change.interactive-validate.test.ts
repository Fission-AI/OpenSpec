import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { runCLI } from '../helpers/run-cli.js';

// Note: We cannot truly simulate TTY prompts in this test runner easily.
// Instead, we verify non-interactive fallback behavior and basic invocation.

describe('change validate (interactive behavior)', () => {
  const projectRoot = process.cwd();
  const testDir = path.join(projectRoot, 'test-change-validate-tmp');
  const changesDir = path.join(testDir, 'openspec', 'changes');
  const bin = path.join(projectRoot, 'bin', 'openspec.js');


  beforeEach(async () => {
    await fs.mkdir(changesDir, { recursive: true });
    const content = `# Change: Demo\n\n## Why\nBecause reasons that are sufficiently long.\n\n## What Changes\n- **spec-x:** Add something`;
    await fs.mkdir(path.join(changesDir, 'demo'), { recursive: true });
    await fs.writeFile(path.join(changesDir, 'demo', 'proposal.md'), content, 'utf-8');
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it('prints list hint and exits non-zero when no arg and non-interactive', () => {
    const originalCwd = process.cwd();
    const originalEnv = { ...process.env };
    try {
      process.chdir(testDir);
      process.env.OPEN_SPEC_INTERACTIVE = '0';
      let err: any;
      try {
        execFileSync('node', [bin, 'change', 'validate'], { encoding: 'utf-8' });
      } catch (e) { err = e; }
      expect(err).toBeDefined();
      expect(err.status).not.toBe(0);
      expect(err.stderr.toString()).toContain('Available IDs:');
      expect(err.stderr.toString()).toContain('openspec change list');
    } finally {
      process.chdir(originalCwd);
      process.env = originalEnv;
    }
  });

  it('prints metadata-specific next steps for an unparseable .openspec.yaml', async () => {
    const chDir = path.join(changesDir, 'broken-metadata');
    const deltaDir = path.join(chDir, 'specs', 'alpha');
    await fs.mkdir(deltaDir, { recursive: true });
    await fs.writeFile(
      path.join(chDir, 'proposal.md'),
      '# Change: Broken metadata\n\n## Why\nBecause the metadata file in this fixture cannot be parsed at all.\n\n## What Changes\n- **alpha:** Add something',
      'utf-8'
    );
    await fs.writeFile(
      path.join(deltaDir, 'spec.md'),
      [
        '## ADDED Requirements',
        '### Requirement: Validator SHALL support alpha change deltas',
        'The validator SHALL accept deltas provided by the test harness.',
        '',
        '#### Scenario: Apply alpha delta',
        '- **GIVEN** the test change delta',
        '- **WHEN** openspec validate runs',
        '- **THEN** the validator reports the change as valid',
      ].join('\n'),
      'utf-8'
    );
    await fs.writeFile(
      path.join(chDir, '.openspec.yaml'),
      'schema: spec-driven\n# maybe add preset: later\ncreated: [2026-12-03\n',
      'utf-8'
    );

    const result = await runCLI(['change', 'validate', 'broken-metadata'], { cwd: testDir });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Could not parse .openspec.yaml');
    expect(result.stderr).toContain('Fix the YAML in .openspec.yaml.');
    expect(result.stderr).not.toContain('or remove the file');
    // The deltas here are fine, so the footer must not send the author to
    // author deltas or scenarios.
    expect(result.stderr).toContain('Do not delete .openspec.yaml to clear this');
    expect(result.stderr).toContain('lose the schema and markers it declares');
    expect(result.stderr).not.toContain('Ensure change has deltas in specs/');
  });

  it.each([
    ['an unparseable .openspec.yaml that names a preset', 'schema: spec-driven\npreset: team\ncreated: [2026-12-03\n'],
    ['no deltas', 'schema: spec-driven\n'],
  ])('exits 1 with --json for a change with %s', async (_, metadata) => {
    const chDir = path.join(changesDir, 'invalid-json');
    await fs.mkdir(chDir, { recursive: true });
    await fs.writeFile(path.join(chDir, '.openspec.yaml'), metadata, 'utf-8');

    const result = await runCLI(['change', 'validate', 'invalid-json', '--json'], { cwd: testDir });
    expect(JSON.parse(result.stdout).valid).toBe(false);
    expect(result.exitCode).toBe(1);
  });
});


