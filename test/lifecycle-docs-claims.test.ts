import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import { LIFECYCLE_HOOKS } from '../src/core/lifecycle.js';
import { runCLI, type RunCLIResult } from './helpers/run-cli.js';
import { createOpenSpecRoot } from './helpers/openspec-fixtures.js';

// Every `lifecycle:` snippet in the docs must work with the real CLI, and the
// CLI output the docs show must match what the CLI prints. Hook resolution,
// modes, and validation rules are covered by the runtime suites.
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC_ROOT = '/Users/you/projects/my-app';

function readPage(relativePath: string): string {
  return fs
    .readFileSync(path.join(REPO_ROOT, 'docs-lab', ...relativePath.split('/')), 'utf-8')
    .replace(/\r\n/g, '\n');
}

const PAGES = {
  guide: 'customize/lifecycle-actions.md',
  projectConfig: 'customize/project-config.md',
  configYaml: 'reference/configuration/config-yaml.md',
  cli: 'reference/cli.md',
};
const GUIDE = readPage(PAGES.guide);
const CLI = readPage(PAGES.cli);
const CLI_LIFECYCLE = CLI.split('\n## openspec lifecycle\n')[1].split('\n## openspec ')[0];
const CLI_INSTRUCTIONS = CLI.split('\n## openspec instructions\n')[1].split('\n## openspec ')[0];
const CLI_VALIDATE = CLI.split('\n## openspec validate\n')[1].split('\n## openspec ')[0];

function fences(markdown: string, lang?: string): string[] {
  return [...markdown.matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)]
    .filter((match) => lang === undefined || match[1] === lang)
    .map((match) => match[2]);
}

function fenceStartingWith(markdown: string, prefix: string): string {
  const found = fences(markdown).filter((body) => body.startsWith(prefix));
  expect(found, `one fence starting with ${prefix}`).toHaveLength(1);
  return found[0];
}

function section(markdown: string, heading: string): string {
  const body = markdown.split(`\n${heading}\n`)[1];
  expect(body, heading).toBeDefined();
  return body.split(/\n#{2,3} /)[0];
}

interface LifecycleBlock {
  actions: Record<string, { title?: string; description?: string; instructions: string }>;
  triggers: { on: string; action: string; mode: string }[];
}

const SNIPPETS = Object.values(PAGES).flatMap((page) =>
  fences(readPage(page), 'yaml')
    .filter((body) => /^lifecycle:/m.test(body))
    .map((body) => ({ page, body, lifecycle: parse(body).lifecycle as LifecycleBlock }))
);

function snippetWith(page: string, ...actionIds: string[]): string {
  const matches = SNIPPETS.filter(
    (snippet) =>
      snippet.page === page &&
      Object.keys(snippet.lifecycle.actions).sort().join() === [...actionIds].sort().join()
  );
  expect(matches, `one ${page} snippet with ${actionIds.join(', ')}`).toHaveLength(1);
  return matches[0].body;
}

const GUIDE_EXAMPLE = () => snippetWith(PAGES.guide, 'run-tests');
const REFERENCE_EXAMPLE = () => snippetWith(PAGES.configYaml, 'check-requirements');

// The `openspec lifecycle actions --json` listing a snippet should produce:
// hooks in order of their first trigger, actions in trigger order.
function expectedHooks({ actions, triggers }: LifecycleBlock) {
  const hooks = [...new Set(triggers.map((trigger) => trigger.on))];
  return hooks.map((hook) => ({
    hook,
    actions: triggers
      .filter((trigger) => trigger.on === hook)
      .map((trigger) => {
        const action = actions[trigger.action];
        return {
          id: trigger.action,
          mode: trigger.mode,
          title: action.title ?? trigger.action,
          ...(action.description ? { description: action.description } : {}),
          instructions: action.instructions.trim(),
        };
      }),
  }));
}

function normalizeJsonRoot(rawJson: string, dir: string): any {
  const parsed = JSON.parse(rawJson);
  if (parsed?.root && typeof parsed.root.path === 'string') {
    expect(parsed.root.path).toBe(dir);
    parsed.root.path = DOC_ROOT;
  }
  return parsed;
}

describe('lifecycle documentation', () => {
  let tempDir: string;
  let env: NodeJS.ProcessEnv;
  let counter = 0;

  beforeAll(() => {
    tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-lc-docs-')));
    env = {
      XDG_DATA_HOME: path.join(tempDir, 'data'),
      XDG_CONFIG_HOME: path.join(tempDir, 'config'),
      OPEN_SPEC_INTERACTIVE: '0',
      OPENSPEC_TELEMETRY: '0',
    };
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  function project(config: string): string {
    const dir = path.join(tempDir, `project-${counter++}`);
    createOpenSpecRoot(dir);
    fs.writeFileSync(path.join(dir, 'openspec', 'config.yaml'), `schema: spec-driven\n${config}`);
    return dir;
  }

  function run(args: string[], cwd: string): Promise<RunCLIResult> {
    return runCLI(args, { cwd, env });
  }

  // Shows CLI output as the docs do: LF line endings, the docs' example root,
  // and forward slashes in displayed paths.
  function asDocs(output: string, dir: string): string {
    return output.replace(/\r\n/g, '\n').split(dir).join(DOC_ROOT).split(path.sep).join('/');
  }

  it('finds the lifecycle examples in the docs', () => {
    expect(SNIPPETS.some((snippet) => snippet.page === PAGES.guide)).toBe(true);
    expect(SNIPPETS.some((snippet) => snippet.page === PAGES.configYaml)).toBe(true);
  });

  it.each(SNIPPETS.map((snippet, index) => [`${snippet.page} #${index}`, snippet]))(
    'loads %s with the real CLI',
    async (_name, snippet) => {
      const dir = project(snippet.body);
      const listing = await run(['lifecycle', 'actions', '--json'], dir);
      expect(listing.exitCode, listing.stdout + listing.stderr).toBe(0);
      expect(JSON.parse(listing.stdout).hooks).toEqual(expectedHooks(snippet.lifecycle));
    }
  );

  it('validates the guide example with validate --all', async () => {
    const dir = project(GUIDE_EXAMPLE());
    const validate = await run(['validate', '--all', '--json'], dir);
    expect(validate.exitCode, validate.stdout + validate.stderr).toBe(0);
    const config = JSON.parse(validate.stdout).items.find((item: any) => item.type === 'config');
    expect(config).toMatchObject({ id: 'lifecycle', valid: true, issues: [] });
  });

  it('shows the real lifecycle response for the guide example in What your agent receives', async () => {
    const dir = project(GUIDE_EXAMPLE());
    const created = await run(['new', 'change', 'add-rate-limit'], dir);
    expect(created.exitCode, created.stdout + created.stderr).toBe(0);

    const apply = await run(['instructions', 'apply', '--change', 'add-rate-limit', '--json'], dir);
    expect(apply.exitCode, apply.stdout + apply.stderr).toBe(0);
    const { lifecycle } = JSON.parse(apply.stdout);
    const shown = JSON.parse(
      fenceStartingWith(section(GUIDE, '## What your agent receives'), '{\n  "lifecycle": {')
    ).lifecycle;

    expect(Object.keys(lifecycle)).toEqual(Object.keys(shown));
    expect(lifecycle.completed).toEqual(shown.completed);
    expect(typeof lifecycle.handling).toBe('string');
    expect(lifecycle.handling.length).toBeGreaterThan(0);
  });

  it('documents every built-in hook in the guide and the config reference', () => {
    const guideHooks = [
      ...section(GUIDE, '## When actions run').matchAll(/^\| `([a-z.]+)` \|/gm),
    ].map((match) => match[1]);
    expect(guideHooks).toEqual([...LIFECYCLE_HOOKS]);

    const reference = readPage(PAGES.configYaml);
    for (const hook of LIFECYCLE_HOOKS) {
      expect(reference).toContain(`\`${hook}\``);
    }
  });

  it('references existing diagram assets in the guide', () => {
    const diagramRefs = [...GUIDE.matchAll(/!\[[^\]]+\]\(\.\.\/(diagrams\/[^)]+)\)/g)].map(
      (match) => match[1]
    );
    expect(diagramRefs.length).toBeGreaterThan(0);
    for (const ref of diagramRefs) {
      expect(fs.existsSync(path.join(REPO_ROOT, 'docs-lab', ref)), ref).toBe(true);
    }
  });

  it('rejects a second top-level lifecycle block, as the guide warns', async () => {
    const dir = project(`${GUIDE_EXAMPLE()}\n${REFERENCE_EXAMPLE()}`);
    const listing = await run(['lifecycle', 'actions'], dir);
    expect(listing.exitCode).toBe(1);
  });

  it('shows the real lifecycle actions output in the CLI reference', async () => {
    const dir = project(REFERENCE_EXAMPLE());

    const listing = await run(['lifecycle', 'actions'], dir);
    expect(asDocs(listing.stdout, dir)).toBe(fenceStartingWith(CLI_LIFECYCLE, 'Lifecycle actions ('));

    const lookup = await run(['lifecycle', 'actions', '--at', 'change.apply.before', '--json'], dir);
    const actual = normalizeJsonRoot(lookup.stdout, dir);
    const shown = JSON.parse(fenceStartingWith(CLI_LIFECYCLE, '{\n  "hook"'));
    const { instructions: shownInstructions, ...shownAction } = shown.actions[0];
    expect(actual.hook).toBe(shown.hook);
    expect(actual.root).toEqual(shown.root);
    expect(actual.actions).toHaveLength(1);
    expect(actual.actions[0]).toMatchObject(shownAction);
    expect(actual.actions[0].instructions.startsWith(shownInstructions.replace(/\.\.\.$/, ''))).toBe(true);

    const help = await run(['lifecycle', 'actions', '--help'], dir);
    for (const flag of ['--at <hook>', '--json', '--store <id>']) {
      expect(help.stdout).toContain(flag);
      expect(CLI_LIFECYCLE).toContain(`| \`${flag}\` |`);
    }

    const empty = await run(['lifecycle', 'actions', '--at', 'custom.release.before'], dir);
    expect(CLI_LIFECYCLE).toContain(`\`${empty.stdout.trim().replace('custom.release.before', '<hook>')}\``);
  });

  it('shows the real lifecycle field in the instructions reference', async () => {
    const dir = project(REFERENCE_EXAMPLE());
    const created = await run(['new', 'change', 'add-rate-limit'], dir);
    expect(created.exitCode, created.stdout + created.stderr).toBe(0);

    const apply = await run(['instructions', 'apply', '--change', 'add-rate-limit', '--json'], dir);
    expect(apply.exitCode, apply.stdout + apply.stderr).toBe(0);
    const { lifecycle } = JSON.parse(apply.stdout);
    const shown = JSON.parse(`{${fenceStartingWith(CLI_INSTRUCTIONS, '"lifecycle": {')}}`).lifecycle;
    expect(Object.keys(lifecycle)).toEqual(Object.keys(shown));
    const { instructions: shownInstructions, ...shownAction } = shown.before[0];
    expect(lifecycle.before[0]).toMatchObject(shownAction);
    expect(lifecycle.before[0].instructions.startsWith(shownInstructions.replace(/\.\.\.$/, ''))).toBe(true);

    const text = await run(['instructions', 'apply', '--change', 'add-rate-limit'], dir);
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain('### Lifecycle Actions');

    const create = await run(['instructions', 'create', '--json'], dir);
    expect(create.exitCode).toBe(0);
    expect(JSON.parse(create.stdout)).toHaveProperty('root');
  });

  it('shows the real errors for an invalid lifecycle block', async () => {
    const dir = project(`lifecycle:
  actions:
    review:
      instructions: Review.
  triggers:
    - on: change.apply.before
      action: review
      mode: suggest
    - on: change.apply.completed
      action: review
      mode: suggest
      policy: block
`);
    const validate = await run(['validate', '--all'], dir);
    expect(validate.exitCode).toBe(1);
    const shownValidate = fenceStartingWith(CLI_VALIDATE, '✓ change/add-rate-limit\n✗ config/lifecycle');
    // Failing items print to stderr, the totals and details line to stdout.
    const lifecycleLines = `${validate.stderr}\n${validate.stdout}`
      .split(/\r?\n/)
      .filter((line) => line.includes('lifecycle'));
    expect(lifecycleLines.length).toBeGreaterThan(0);
    for (const line of lifecycleLines) {
      expect(shownValidate).toContain(line);
    }

    const listing = await run(['lifecycle', 'actions'], dir);
    expect(listing.exitCode).toBe(1);
    expect(CLI_LIFECYCLE).toContain(asDocs(listing.stderr.trim(), dir));

    const createJson = await run(['instructions', 'create', '--json'], dir);
    expect(createJson.exitCode).toBe(0);
    const { lifecycleError } = JSON.parse(createJson.stdout);
    expect(Object.keys(lifecycleError).sort()).toEqual(['fix', 'issues', 'message']);

    const createText = await run(['instructions', 'create'], dir);
    expect(createText.exitCode).toBe(0);
    expect(createText.stdout).toContain('### Lifecycle Config Error');
  });
});
