import * as fs from 'node:fs';
import * as path from 'node:path';

/** A schema with these artifacts. Each one writes `<id>.md`. */
export function schemaYaml(name: string, artifacts: string[]): string {
  return [
    `name: ${name}`,
    'version: 1',
    `description: The ${name} schema`,
    'artifacts:',
    ...artifacts.flatMap((id) => [
      `  - id: ${id}`,
      `    generates: ${id}.md`,
      `    description: The ${id} artifact`,
      `    template: ${id}.md`,
      `    instruction: Write the ${id}.`,
      '    requires: []',
    ]),
    '',
  ].join('\n');
}

/** Writes a schema, with a template for each artifact that says which schema it's from. */
export function writeSchema(schemasDir: string, name: string, artifacts: string[], from = name): void {
  const dir = path.join(schemasDir, name);
  fs.mkdirSync(path.join(dir, 'templates'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'schema.yaml'), schemaYaml(name, artifacts));
  for (const id of artifacts) {
    fs.writeFileSync(path.join(dir, 'templates', `${id}.md`), `# ${id} from ${from}\n`);
  }
}

/** Writes `presets/<name>.yaml` in a preset collection. */
export function writePreset(collectionDir: string, name: string, content: string): string {
  const file = path.join(collectionDir, 'presets', `${name}.yaml`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

/** The `presets` list for config.yaml. JSON strings keep Windows paths intact. */
export function presetsYaml(
  entries: Array<{ path: string; use: string[] } | { repo: string; sha: string; use: string[] }>
): string {
  return `presets: ${JSON.stringify(entries)}\n`;
}
