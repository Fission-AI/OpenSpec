import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { createTwoFilesPatch } from 'diff';
import { FileSystemUtils } from '../utils/file-system.js';

const run = promisify(execFile);

export interface SpecComparison {
  base: string | null;
  diff: string;
  note: string;
}

/**
 * A local file comparison, never a claim that every edit belongs to the
 * proposal. Read blobs directly so this works with a dirty index, an untracked
 * spec, a nested project or a linked worktree. No branch or remote lookup.
 */
export async function compareWorkingSpecs(projectRoot: string, paths: string[]): Promise<SpecComparison> {
  if (!paths.length) return { base: null, diff: '', note: 'No spec changes proposed.' };

  async function git(...args: string[]): Promise<string> {
    const result = await run('git', ['--no-optional-locks', '--literal-pathspecs', ...args], {
      cwd: projectRoot, windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 10000,
    });
    return result.stdout;
  }

  let base: string;
  try {
    base = (await git('rev-parse', '--verify', 'HEAD')).trim();
  } catch {
    return {
      base: null, diff: '',
      note: 'No Git baseline available here. Review the current wording in the listed specs.',
    };
  }

  const files = paths.map(file => FileSystemUtils.toPosixPath(path.relative(projectRoot, file)));
  // Distinguish an untracked file from a failed read of a tracked one.
  const tracked = new Set((await git('ls-tree', '-z', '--name-only', base, '--', ...files)).split('\0'));
  const edits: string[] = [];
  for (const [index, file] of files.entries()) {
    const existed = tracked.has(file);
    // A checkout with core.autocrlf can use different line endings from its blobs.
    const before = existed ? (await git('cat-file', 'blob', `${base}:./${file}`)).replace(/\r\n/g, '\n') : '';
    const after = (await readFile(paths[index], 'utf8')).replace(/\r\n/g, '\n');
    if (before === after) continue;
    edits.push(createTwoFilesPatch(existed ? `a/${file}` : '/dev/null', `b/${file}`, before, after));
  }
  return {
    base, diff: edits.join(''),
    note: edits.length
      ? `Working copy vs HEAD (${base.slice(0, 10)}). Includes all edits to the listed specs.`
      : 'No local spec edits since HEAD. Check the commit or pull request for earlier edits.',
  };
}
