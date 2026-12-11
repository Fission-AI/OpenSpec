import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import { parsePresetLinks } from '../src/core/presets/links.js';
import { createOpenSpecRoot } from './helpers/openspec-fixtures.js';
import { presetsYaml, writePreset } from './helpers/presets.js';
import { runCLI, type RunCLIResult } from './helpers/run-cli.js';
import { cleanupTempPath } from './helpers/temp-cleanup.js';

// The presets and links shown in the docs must work with the real CLI. The
// rules behind them are covered by the runtime suites.
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readPage(relativePath: string): string {
  return fs
    .readFileSync(path.join(REPO_ROOT, 'docs-lab', ...relativePath.split('/')), 'utf-8')
    .replace(/\r\n/g, '\n');
}

const GUIDE = readPage('customize/presets.md');
const CONFIG_REFERENCE = readPage('reference/configuration/config-yaml.md');

function yamlFences(markdown: string): any[] {
  return [...markdown.matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map((match) => parse(match[1]));
}

const GUIDE_PRESETS = yamlFences(GUIDE).filter((body) => 'schema' in body);
const LINKS = [...yamlFences(GUIDE), ...yamlFences(CONFIG_REFERENCE)]
  .filter((body) => 'presets' in body)
  .flatMap((body) => body.presets as Array<{ path?: string; repo?: string; use: string[] }>);

describe('presets documentation', () => {
  let tempDir: string;
  let env: NodeJS.ProcessEnv;
  let counter = 0;

  beforeAll(() => {
    tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-presets-docs-')));
    env = {
      XDG_DATA_HOME: path.join(tempDir, 'data'),
      XDG_CONFIG_HOME: path.join(tempDir, 'config'),
    };
  });

  afterAll(() => cleanupTempPath(tempDir));

  function project(): string {
    const dir = path.join(tempDir, `project-${counter++}`);
    createOpenSpecRoot(dir);
    return dir;
  }

  function run(args: string[], cwd: string): Promise<RunCLIResult> {
    return runCLI(args, { cwd, env });
  }

  it('finds the examples in the docs', () => {
    expect(GUIDE_PRESETS.length).toBeGreaterThan(0);
    expect(LINKS.length).toBeGreaterThan(1);
  });

  it.each(GUIDE_PRESETS.map((preset, index) => [index, preset]))(
    'shows a preset that works (example %i)',
    async (_, preset) => {
      const collection = path.join(tempDir, `collection-${counter++}`);
      writePreset(collection, 'strict-tdd', JSON.stringify(preset));
      const dir = project();
      fs.writeFileSync(
        path.join(dir, 'openspec', 'config.yaml'),
        presetsYaml([{ path: collection, use: ['strict-tdd'] }])
      );
      const result = await run(['status', '--json'], dir);
      expect(result.exitCode, result.stdout + result.stderr).toBe(0);
    }
  );

  it('shows links to git repos that are valid', () => {
    const entries = LINKS.filter((entry) => entry.repo);
    expect(entries.length).toBeGreaterThan(1);
    for (const entry of entries) {
      expect(parsePresetLinks([entry], 'config.yaml')).toEqual([entry]);
    }
  });

  it.each(LINKS.filter((entry) => entry.path).map((entry) => [entry.path, entry]))(
    'shows a link to a local folder that works (%s)',
    async (_, entry) => {
      const collection = path.join(tempDir, `collection-${counter++}`);
      for (const name of entry.use) {
        writePreset(collection, name, 'schema: spec-driven\n');
      }
      const dir = project();
      const config = path.join(dir, 'openspec', 'config.yaml');
      fs.writeFileSync(config, presetsYaml([{ ...entry, path: collection }]));
      const linked = await run(['status', '--json'], dir);
      expect(linked.exitCode, linked.stdout + linked.stderr).toBe(0);

      // The path as shown is absolute, so it only fails for not being here.
      fs.writeFileSync(config, JSON.stringify({ presets: [entry] }));
      const shown = await run(['status', '--json'], dir);
      expect(JSON.parse(shown.stdout).status[0].code).toBe('preset_collection_missing');
    }
  );
});
