import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isolatedGitEnv } from './store-git.js';

const FAKE_SSH = fileURLToPath(new URL('./fake-ssh.mjs', import.meta.url));

/**
 * A git host for tests that download repos. Git connects to it over SSH, as it
 * would to a real one, but with an SSH command that stays on this machine.
 * Pass `env` to whatever runs Git.
 */
export class FakeGitHost {
  readonly env: NodeJS.ProcessEnv;
  private readonly logFile: string;

  constructor(private readonly dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.logFile = path.join(dir, 'connections.log');
    const command = [process.execPath, FAKE_SSH].map((part) => `"${part.replace(/\\/g, '/')}"`);
    this.env = {
      ...isolatedGitEnv(dir),
      GIT_SSH_COMMAND: command.join(' '),
      GIT_SSH_VARIANT: 'ssh',
      FAKE_SSH_ROOT: dir,
      FAKE_SSH_LOG: this.logFile,
    };
  }

  url(repo: string): string {
    return `git@git.example.com:${repo}.git`;
  }

  /** Makes every connection fail, or lets them through again. */
  fail(failure: 'offline' | 'denied' | null): void {
    this.env.FAKE_SSH_FAILURE = failure ?? '';
  }

  /** How many times Git has connected. */
  get connections(): number {
    return fs.existsSync(this.logFile)
      ? fs.readFileSync(this.logFile, 'utf-8').trimEnd().split('\n').length
      : 0;
  }

  /**
   * Commits files to a repo, creating it if needed, and returns the commit's
   * hash. A file set to null is deleted.
   */
  commit(repo: string, files: Record<string, string | null>): string {
    const dir = path.join(this.dir, `${repo}.git`);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      this.git(dir, 'init', '--quiet', '--initial-branch=main');
    }
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(dir, ...name.split('/'));
      if (content === null) {
        fs.rmSync(file);
      } else {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
      }
    }
    this.git(dir, 'add', '--all');
    this.git(dir, 'commit', '--quiet', '--allow-empty', '--message=Update');
    return this.git(dir, 'rev-parse', 'HEAD').trim();
  }

  git(cwd: string, ...args: string[]): string {
    return execFileSync('git', ['-c', 'core.longpaths=true', '-c', 'core.autocrlf=false', ...args], {
      cwd,
      env: { ...process.env, ...this.env },
      encoding: 'utf-8',
    });
  }
}
