import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'fs';
import { existsSync, readFileSync, readdirSync } from 'fs';
import os from 'os';
import path from 'path';
import { skillFolderHash } from '../../src/core/skill-installer.js';
import { cliProjectRoot, runCLI } from '../helpers/run-cli.js';

// The router skill and its references/ files, installed and refreshed by the
// real CLI through the `skills` package. Every case runs in a fresh process
// with its own throwaway home, as the other install tests do.

const ROUTER = 'openspec';
const REFERENCES = [
  'references/answers.md',
  'references/project-config.md',
  'references/where-things-stand.md',
];
const ROUTER_FILES = ['SKILL.md', ...REFERENCES];

const published = (file: string) => readFileSync(path.join(cliProjectRoot, 'skills', ROUTER, file), 'utf8');
/** Every file in a skill folder, by path inside it. */
const filesIn = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();

describe('the router skill and its references', { timeout: 60_000 }, () => {
  let box: string;
  let home: string;
  let env: NodeJS.ProcessEnv;

  beforeEach(async () => {
    box = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-router-')));
    home = path.join(box, 'home');
    await fs.mkdir(home, { recursive: true });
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

  const project = async () => {
    const dir = path.join(box, 'app');
    await fs.mkdir(dir, { recursive: true });
    return dir;
  };
  const cli = async (cwd: string, ...args: string[]) => {
    const result = await runCLI(args, { cwd, env, timeoutMs: 60000 });
    expect(result.exitCode, result.stderr || result.stdout).toBe(0);
    return result;
  };
  const setWorkflows = async (workflows: string[]) => {
    const file = path.join(home, '.config', 'openspec', 'config.json');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ profile: 'custom', workflows }));
  };
  /**
   * The router as an earlier release left it: an older reference, one this
   * release no longer ships, and SKILL.md recording their digest.
   */
  const makeStale = async (folder: string) => {
    await fs.rm(path.join(folder, 'references', 'project-config.md'));
    await fs.writeFile(path.join(folder, 'references', 'answers.md'), 'An older reference.\n');
    await fs.writeFile(path.join(folder, 'references', 'without-skills.md'), 'A retired reference.\n');
    const skill = path.join(folder, 'SKILL.md');
    await fs.writeFile(skill, readFileSync(skill, 'utf8').replace(/references: "[0-9a-f]+"/, 'references: "000000000000"'));
  };
  /** A reference deleted and another edited by hand, with SKILL.md left as published. */
  const damageReferences = async (folder: string) => {
    await fs.rm(path.join(folder, 'references', 'project-config.md'));
    await fs.appendFile(path.join(folder, 'references', 'where-things-stand.md'), 'A local edit.\n');
  };
  const expectPublished = (folder: string) => {
    expect(filesIn(folder)).toEqual(ROUTER_FILES);
    for (const file of ROUTER_FILES) {
      expect(readFileSync(path.join(folder, file), 'utf8').replace(/\r\n/g, '\n'), file).toBe(published(file));
    }
  };

  it('publishes the router with its references, and SKILL.md says when to read each', () => {
    expect(filesIn(path.join(cliProjectRoot, 'skills', ROUTER))).toEqual(ROUTER_FILES);
    const skill = published('SKILL.md');
    for (const reference of REFERENCES) expect(skill).toContain(`\`${reference}\``);
  });

  describe('in a project', () => {
    it('installs the router and its references for the project and its tool', async () => {
      const dir = await project();
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');

      expectPublished(path.join(dir, '.agents', 'skills', ROUTER));
      // Claude Code reads its own folder: a link to the shared copy, or a plain copy where links can't be made.
      expectPublished(path.join(dir, '.claude', 'skills', ROUTER));
    });

    it('refreshes a stale reference and removes a retired one on update', async () => {
      const dir = await project();
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');
      await makeStale(path.join(dir, '.agents', 'skills', ROUTER));

      await cli(dir, 'update');

      expectPublished(path.join(dir, '.agents', 'skills', ROUTER));
      expectPublished(path.join(dir, '.claude', 'skills', ROUTER));
      expect((await runCLI(['update'], { cwd: dir, env, timeoutMs: 60000 })).stdout).toContain('up to date');
    });

    it('puts back a reference that was deleted or edited by hand', async () => {
      const dir = await project();
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');
      await damageReferences(path.join(dir, '.agents', 'skills', ROUTER));

      await cli(dir, 'update');

      expectPublished(path.join(dir, '.agents', 'skills', ROUTER));
      expectPublished(path.join(dir, '.claude', 'skills', ROUTER));
    });

    it('keeps the router on a custom profile, which cannot leave it out', async () => {
      const dir = await project();
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');
      await setWorkflows(['apply']);

      const update = await cli(dir, 'update');

      expect(readdirSync(path.join(dir, '.agents', 'skills')).filter((name) => name.startsWith(ROUTER)).sort())
        .toEqual([ROUTER, 'openspec-apply-change']);
      expectPublished(path.join(dir, '.agents', 'skills', ROUTER));
      expectPublished(path.join(dir, '.claude', 'skills', ROUTER));
      expect(update.stdout).not.toContain('router');
      expect((await cli(dir, 'update')).stdout).toContain('up to date');
    });

    it('installs the router on a custom profile from the start', async () => {
      const dir = await project();
      await setWorkflows(['explore']);

      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');

      expectPublished(path.join(dir, '.agents', 'skills', ROUTER));
    });

    it('removes the router with its references when the profile has no workflows', async () => {
      const dir = await project();
      await cli(dir, 'init', '--scope', 'project', '--tools', 'claude');
      await setWorkflows([]);

      await cli(dir, 'update');

      expect(existsSync(path.join(dir, '.agents', 'skills', ROUTER))).toBe(false);
      expect(existsSync(path.join(dir, '.claude', 'skills', ROUTER))).toBe(false);
    });
  });

  describe('for this machine', () => {
    const globalRouter = () => path.join(home, '.agents', 'skills', ROUTER);

    it('installs the router and its references once for the machine', async () => {
      const dir = await project();
      await cli(dir, 'init', '--scope', 'global', '--tools', 'claude');

      expectPublished(globalRouter());
      expectPublished(path.join(home, '.claude', 'skills', ROUTER));
      expect(existsSync(path.join(dir, '.agents'))).toBe(false);
    });

    it('keeps an edited global reference and repairs a missing one once the edit is saved elsewhere', async () => {
      const dir = await project();
      await cli(dir, 'init', '--scope', 'global', '--tools', 'claude');
      await damageReferences(globalRouter());

      const editedReference = 'references/where-things-stand.md';
      const edited = path.join(globalRouter(), editedReference);
      const refused = await runCLI(['update'], { cwd: dir, env });
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toContain(editedReference);
      expect(readFileSync(edited, 'utf8')).toContain('A local edit.');
      await fs.rename(edited, path.join(home, 'saved.md'));
      await cli(dir, 'update');
      expectPublished(globalRouter());
    });

    it('refreshes a stale reference, removes a retired one, keeps the router on a custom profile, and removes it with the last workflow', async () => {
      const dir = await project();
      await cli(dir, 'init', '--scope', 'global', '--tools', 'claude');
      await makeStale(globalRouter());
      // An untouched older install has a matching folder hash in the skills lock.
      const lockFile = path.join(env.XDG_STATE_HOME!, 'skills', '.skill-lock.json');
      const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
      const previous = filesIn(globalRouter()).map(file => [file, readFileSync(path.join(globalRouter(), file), 'utf8')] as const);
      lock.skills[ROUTER].skillFolderHash = skillFolderHash(new Map(previous));
      await fs.writeFile(lockFile, JSON.stringify(lock));

      await cli(dir, 'update');
      expectPublished(globalRouter());

      await setWorkflows(['apply']);
      await cli(dir, 'update');
      expectPublished(globalRouter());
      expect(existsSync(path.join(home, '.agents', 'skills', 'openspec-propose'))).toBe(false);

      await setWorkflows([]);
      await cli(dir, 'update');
      expect(existsSync(globalRouter())).toBe(false);
      expect(existsSync(path.join(home, '.claude', 'skills', ROUTER))).toBe(false);
    });
  });
});
