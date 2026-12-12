import { promises as fs } from 'node:fs';
import path from 'node:path';
import { readChangeMetadata } from '../utils/change-metadata.js';
import { FileSystemUtils } from '../utils/file-system.js';
import { parseConfigYaml, resolveConfigFilePath } from './project-config.js';
import { replaceProjectConfig } from './edit-project-config.js';
import { replaceSetting } from './presets/edit-yaml.js';
import { CURRENT_SPEC_DRIVEN, newProjectSchema } from './working-specs.js';

interface Upgrade {
  file: string;
  before: string;
  after: string;
  message: string;
}

/** Only offer the upgrade when every open change already has a durable choice. */
export async function planWorkflowUpgrade(root: string): Promise<Upgrade | undefined> {
  const file = resolveConfigFilePath(root);
  if (!file || newProjectSchema(root) !== CURRENT_SPEC_DRIVEN) return;
  try {
    FileSystemUtils.assertProjectArtifactPath(root, file);
    const before = await fs.readFile(file, 'utf8');
    const config = parseConfigYaml(before);
    if (config?.schema !== 'spec-driven' || config.store !== undefined || config.presets !== undefined) return;
    const after = replaceSetting(file, before, 'schema', 'schema', CURRENT_SPEC_DRIVEN);
    const changes = path.join(root, 'openspec', 'changes');
    FileSystemUtils.assertPathWithin(root, changes);
    const entries = await fs.readdir(changes, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    let count = 0;
    for (const entry of entries) {
      if (entry.name === 'archive' || entry.name.startsWith('.')) continue;
      if (entry.isSymbolicLink()) return;
      if (!entry.isDirectory()) continue;
      if (!readChangeMetadata(path.join(changes, entry.name), root)) return;
      count++;
    }
    const message = [
      'Propose can now edit the actual spec in your working copy before you write code.',
      'Archive will leave that spec alone. Everyone sharing this folder sees the draft immediately.',
      count ? `Open changes keep their current workflow (${count}).` : '',
      `If you accept, OpenSpec changes only the schema line in ${FileSystemUtils.toPosixPath(path.relative(root, file))} to ${CURRENT_SPEC_DRIVEN}.`,
    ].filter(Boolean).join(' ');
    return { file, before, after, message };
  } catch {
    // Unreadable work, an ambiguous config or an older unpinned change must
    // not turn a routine skill refresh into a workflow migration.
    return;
  }
}

export async function applyWorkflowUpgrade(root: string, offered: Upgrade): Promise<string> {
  const current = await planWorkflowUpgrade(root);
  if (!current || current.file !== offered.file || current.before !== offered.before || current.message !== offered.message) {
    throw new Error('The project changed during the prompt. Run openspec update again to review it.');
  }
  const saved = await replaceProjectConfig(root, current.file, current.after);
  return FileSystemUtils.toPosixPath(path.relative(root, saved));
}
