import path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

import { loadSchema } from '../../../src/core/artifact-graph/schema.js';
import { parseTaskLines } from '../../../src/utils/task-progress.js';

const repoRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const defaultSchema = loadSchema(path.join(repoRoot, 'schemas', 'spec-driven', 'schema.yaml'));

describe('default task guidance', () => {
  it('keeps the workflow follow-up example out of tracked tasks (#1790)', () => {
    const tasks = defaultSchema.artifacts.find(artifact => artifact.id === 'tasks');
    expect(tasks).toBeDefined();

    const examples = [...tasks!.instruction.matchAll(/```\s*([\s\S]*?)```/g)];
    expect(examples).toHaveLength(2);
    const implementation = examples[0][1];
    const heading = /^## Workflow follow-up\s*$/m;
    expect(implementation).not.toMatch(heading);
    const followUp = examples[1][1];
    expect(followUp).toMatch(heading);
    expect(parseTaskLines(followUp)).toEqual([]);
    expect(parseTaskLines(`${implementation}\n${followUp}`)).toEqual(
      parseTaskLines(implementation)
    );
  });
});
