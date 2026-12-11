/**
 * Downloaded preset collections. Each commit is a folder in OpenSpec's global
 * data directory. The folder only exists once its download is complete, so
 * commands can use it as soon as they see it.
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { getGlobalDataDir } from '../global-config.js';
import { repoNameFromGitUrl } from '../store/git.js';
import { PresetError } from './errors.js';
import { downloadCommit, findLatestCommit, GIT_TIME_LIMIT_MS, GitError } from './git.js';

/** Where a commit of a preset collection is, once it's downloaded. */
export function presetCollectionDir(repo: string, sha: string): string {
  const name = (repoNameFromGitUrl(repo) ?? 'presets').replace(/[^\w.-]/g, '-').slice(0, 40);
  const hash = createHash('sha256').update(repo).digest('hex').slice(0, 12);
  return path.join(getGlobalDataDir(), 'presets', `${name}-${hash}`, sha);
}

/**
 * Gets a commit of a preset collection, and returns its folder. Goes online
 * only if it isn't on this machine yet.
 *
 * @throws PresetError
 */
export async function getPresetCollection(
  repo: string,
  sha: string,
  options: { onDownload?: () => void; download?: typeof downloadCommit } = {}
): Promise<string> {
  const dir = presetCollectionDir(repo, sha);
  if (fs.existsSync(dir)) {
    return dir;
  }

  options.onDownload?.();
  const temp = await makeTempDir(path.dirname(dir), repo);
  try {
    await (options.download ?? downloadCommit)(repo, sha, temp);
    await fs.promises.rm(path.join(temp, '.git'), REMOVE);
    await moveIntoPlace(temp, dir);
  } catch (error) {
    throw toPresetError(error, repo, sha);
  } finally {
    await fs.promises.rm(temp, REMOVE).catch(() => undefined);
  }
  return dir;
}

/**
 * Looks up the latest commit on a preset collection's default branch.
 *
 * @throws PresetError
 */
export async function getLatestCommit(repo: string): Promise<string> {
  const temp = await makeTempDir(path.join(getGlobalDataDir(), 'presets'), repo);
  try {
    return await findLatestCommit(repo, temp);
  } catch (error) {
    throw toPresetError(error, repo);
  } finally {
    await fs.promises.rm(temp, REMOVE).catch(() => undefined);
  }
}

/** Retried, because antivirus software on Windows can briefly lock new files. */
const REMOVE = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 };

/**
 * Renames a finished download into place. If another command got there first,
 * its copy is used: both are of the same commit.
 */
export async function moveIntoPlace(
  temp: string,
  dir: string,
  rename: (from: string, to: string) => Promise<void> = fs.promises.rename
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await rename(temp, dir);
      return;
    } catch (error) {
      if (fs.existsSync(dir)) {
        return;
      }
      // Windows reports these while antivirus software has a file open.
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (attempt === 10 || !['EPERM', 'EACCES', 'EBUSY'].includes(code)) {
        throw error;
      }
      await sleep(50 * attempt);
    }
  }
}

async function makeTempDir(parent: string, repo: string): Promise<string> {
  try {
    await fs.promises.mkdir(parent, { recursive: true });
    return await fs.promises.mkdtemp(path.join(parent, '.tmp-'));
  } catch (error) {
    throw toPresetError(error, repo);
  }
}

function toPresetError(error: unknown, repo: string, sha?: string): PresetError {
  const couldNot = `Couldn't download the preset collection ${repo}`;
  const elsewhere =
    sha === undefined
      ? 'Run this command somewhere with internet access, such as your own terminal.'
      : 'Run openspec list somewhere with internet access, such as your own terminal. ' +
        'Or clone the repo yourself, and in openspec/config.yaml replace repo and sha with path.';
  const failed = (reason: string, fix: string) =>
    new PresetError(`${couldNot}: ${reason}`, 'preset_download_failed', { target: 'preset', fix });

  if (!(error instanceof GitError)) {
    const { code, message } = error as NodeJS.ErrnoException;
    return ['EPERM', 'EACCES', 'EROFS'].includes(code ?? '')
      ? failed(`can't write to ${path.join(getGlobalDataDir(), 'presets')}.`, elsewhere)
      : failed(message, 'Try again.');
  }
  switch (error.failure) {
    case 'not-installed':
      return failed("Git isn't installed.", 'Install Git: https://git-scm.com/downloads');
    case 'timed-out':
      return failed(
        `it timed out after ${GIT_TIME_LIMIT_MS / 60_000} minutes.`,
        `Try again. ${elsewhere}`
      );
    case 'offline':
      return failed(`this machine can't reach its git host (${error.message}).`, elsewhere);
    case 'no-such-commit':
      return new PresetError(
        `The preset collection ${repo} doesn't have the commit ${sha}.`,
        'preset_commit_missing',
        { target: 'preset', fix: 'Move to its latest commit with: openspec preset update' }
      );
    case 'other':
      return failed(
        `${error.message}.`,
        'Check the URL, and that you can clone the repo with Git on this machine.'
      );
  }
}
