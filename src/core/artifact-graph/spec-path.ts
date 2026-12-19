import path from 'node:path';
import { FileSystemUtils } from '../../utils/file-system.js';

/**
 * Returns whether an artifact generates files under the change's specs/ tree.
 */
export function isSpecsArtifactPath(generates: string): boolean {
  const normalized = path.posix.normalize(FileSystemUtils.toPosixPath(generates));
  return normalized.startsWith('specs/');
}
