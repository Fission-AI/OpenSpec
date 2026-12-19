import { promises as fs } from 'node:fs';
import path from 'node:path';
import { FileSystemUtils } from '../utils/file-system.js';
import { writeFileAtomically } from './file-state.js';

/** Preserve file permissions and any in-project link to the real config. */
export async function replaceProjectConfig(projectPath: string, configPath: string, content: string): Promise<string> {
  // Replace the file behind an in-project symlink and name that file in the commit hint.
  const root = await fs.realpath(projectPath);
  const target = await fs.realpath(configPath);
  FileSystemUtils.assertProjectArtifactPath(root, target);
  // Rename alone would allow replacing a read-only file in a writable directory.
  if (!(await FileSystemUtils.canWriteFile(target))) throw new Error('The config is not writable.');
  const { mode, gid } = await fs.stat(target);
  await writeFileAtomically(target, content, { mode: mode & 0o777, gid });
  return path.join(projectPath, path.relative(root, target));
}
