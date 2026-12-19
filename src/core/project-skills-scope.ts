/**
 * The team's choice to keep OpenSpec's skills in the repository, recorded as
 * `skillsScope: project` in `openspec/config.yaml`. It sits with the project's
 * other settings, so it is reviewed and committed like them, and a teammate
 * who pulls it is not asked again.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { type Document, isAlias, isMap, isNode, isScalar, parseDocument } from 'yaml';
import { FileSystemUtils } from '../utils/file-system.js';
import { YamlEditError, changeSettings, replaceSetting } from '../utils/edit-yaml.js';
import { writeFileAtomically } from './file-state.js';
import { readProjectConfig, resolveConfigFilePath } from './project-config.js';

const KEY = 'skillsScope';

async function replaceConfig(projectPath: string, configPath: string, content: string): Promise<string> {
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

/** Whether the project recorded that its skills stay in the repository. */
export function keepsProjectSkills(projectPath: string): boolean {
  return readProjectConfig(projectPath)?.skillsScope === 'project';
}

/**
 * Return the file to commit, or undefined if the choice was already saved.
 * Throw before writing when the config can't be edited safely.
 */
export async function rememberProjectSkills(projectPath: string): Promise<string | undefined> {
  const configPath = resolveConfigFilePath(projectPath);
  if (!configPath) {
    const file = FileSystemUtils.resolveProjectArtifactPath(projectPath, 'openspec/config.yaml');
    await writeFileAtomically(file, `schema: spec-driven\n${KEY}: project\n`, { mode: 0o666 & ~process.umask() });
    return file;
  }
  FileSystemUtils.assertProjectArtifactPath(projectPath, configPath);
  const source = await FileSystemUtils.readFile(configPath);
  const doc: Document = parseDocument(source);
  if (doc.errors.length > 0 || (doc.contents !== null && !isMap(doc.contents))) {
    throw new Error('The config must be a valid YAML mapping.');
  }
  const scope = doc.get(KEY, true);
  const value = isAlias(scope) ? scope.resolve(doc) : scope;
  if (isScalar(value) && value.value === 'project') return;
  // Updating an anchor changes its aliases. Replacing an alias drops the link and its comments.
  if (isAlias(scope) || (isNode(scope) && scope.anchor)) {
    throw new Error('The skillsScope setting uses a YAML anchor or alias. Separate it from any linked settings first.');
  }
  let content: string;
  try {
    // A new setting goes after the last one, above the example comments.
    content = isScalar(scope)
      ? replaceSetting(configPath, source, KEY, KEY, 'project')
      : changeSettings(configPath, source, { [KEY]: `${KEY}: project\n` }, { add: 'after-last' });
  } catch (error) {
    if (!(error instanceof YamlEditError)) throw error;
    doc.set(KEY, 'project'); // For example, the config is written in braces.
    content = doc.toString();
  }
  return replaceConfig(projectPath, configPath, content);
}

/** A failed config edit should not undo a successful install or stop an update. */
export async function rememberProjectSkillsAndReport(projectPath: string): Promise<void> {
  try {
    const saved = await rememberProjectSkills(projectPath);
    if (!saved) return;
    const file = FileSystemUtils.toPosixPath(path.relative(projectPath, saved));
    console.log(`Saved "skillsScope: project". Commit ${file} to share this choice with your team.`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const config = resolveConfigFilePath(projectPath);
    const file = config ? FileSystemUtils.toPosixPath(path.relative(projectPath, config)) : 'openspec/config.yaml';
    console.log(
      `Could not save the skills location in ${file}. ${reason}\n` +
      'Update may ask again. To keep skills in this repo, set "skillsScope: project" by hand.'
    );
  }
}

/** A switch to global skills must clear the saved choice before removing the project copies. */
export async function forgetProjectSkills(projectPath: string): Promise<void> {
  const configPath = resolveConfigFilePath(projectPath);
  if (!configPath) return;
  try {
    FileSystemUtils.assertProjectArtifactPath(projectPath, configPath);
    const source = await FileSystemUtils.readFile(configPath);
    const doc = parseDocument(source);
    if (!isMap(doc.contents) || !doc.has(KEY)) return;
    if (doc.errors.length) throw new Error('Fix the invalid YAML.');
    let content: string;
    try {
      content = changeSettings(configPath, source, { [KEY]: null });
    } catch (error) {
      if (!(error instanceof YamlEditError)) throw error;
      doc.delete(KEY); // For example, the config is written in braces.
      content = doc.toString();
    }
    await replaceConfig(projectPath, configPath, content);
  } catch (error) {
    const file = FileSystemUtils.toPosixPath(path.relative(projectPath, configPath));
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Could not clear skillsScope in ${file}. ${reason}\n` +
      'Project skills were kept. Check file permissions and locks, then retry the switch.'
    );
  }
}
