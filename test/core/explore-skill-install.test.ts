import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs, readFileSync, readdirSync } from 'fs';
import os from 'os';
import path from 'path';
import { cliProjectRoot, runCLI } from '../helpers/run-cli.js';

// Explore's references/ files, installed and refreshed by the real CLI. The
// reference machinery itself is covered through the router in
// router-skill.test.ts. This covers what is new for a workflow skill: a skill
// that was one file in the last release gains its references on update.

const EXPLORE = 'openspec-explore';
const FILES = [
  'SKILL.md',
  'references/capture-decisions.md',
  'references/create-change.md',
  'references/project-recovery.md',
];

const published = (file: string) => readFileSync(path.join(cliProjectRoot, 'skills', EXPLORE, file), 'utf8');
const filesIn = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();

describe('the explore skill and its references', { timeout: 60_000 }, () => {
  let box: string;
  let dir: string;
  let env: NodeJS.ProcessEnv;

  beforeEach(async () => {
    box = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-explore-')));
    const home = path.join(box, 'home');
    dir = path.join(box, 'app');
    await fs.mkdir(home, { recursive: true });
    await fs.mkdir(dir, { recursive: true });
    env = {
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: path.join(home, '.config'),
      XDG_DATA_HOME: path.join(home, '.local', 'share'),
      XDG_STATE_HOME: path.join(home, '.local', 'state'),
      LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
      APPDATA: path.join(home, 'AppData', 'Roaming'),
      CODEX_HOME: path.join(home, '.codex'),
      CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    };
  });

  afterEach(async () => {
    await fs.rm(box, { recursive: true, force: true });
  });

  const cli = async (...args: string[]) => {
    const result = await runCLI(args, { cwd: dir, env, timeoutMs: 60000 });
    expect(result.exitCode, result.stderr || result.stdout).toBe(0);
    return result;
  };
  const expectPublished = (folder: string) => {
    expect(filesIn(folder)).toEqual(FILES);
    for (const file of FILES) {
      expect(readFileSync(path.join(folder, file), 'utf8').replace(/\r\n/g, '\n'), file).toBe(published(file));
    }
  };

  it('publishes every reference SKILL.md tells the agent to read', () => {
    expect(filesIn(path.join(cliProjectRoot, 'skills', EXPLORE))).toEqual(FILES);
    const named = [...published('SKILL.md').matchAll(/`(references\/[a-z-]+\.md)`/g)].map((match) => match[1]);
    expect([...new Set(named)].sort()).toEqual(FILES.slice(1));
  });

  it('installs explore with its references where the agent reads them', async () => {
    await cli('init', '--scope', 'project', '--tools', 'claude');

    expectPublished(path.join(dir, '.agents', 'skills', EXPLORE));
    expectPublished(path.join(dir, '.claude', 'skills', EXPLORE));
  });

  it('adds the references to an explore skill installed before it had any', async () => {
    await cli('init', '--scope', 'project', '--tools', 'claude');
    const folder = path.join(dir, '.agents', 'skills', EXPLORE);
    await fs.rm(path.join(folder, 'references'), { recursive: true });
    const skill = path.join(folder, 'SKILL.md');
    const [, frontmatter] = /^(---\n[\s\S]*?\n---\n)/.exec(readFileSync(skill, 'utf8'))!;
    await fs.writeFile(skill, `${frontmatter.replace(/^ {2}references: .*\n/m, '')}\nThe one-file explore skill of an earlier release.\n`);

    await cli('update');

    expectPublished(folder);
    expectPublished(path.join(dir, '.claude', 'skills', EXPLORE));
    expect((await cli('update')).stdout).toContain('up to date');
  });
});
