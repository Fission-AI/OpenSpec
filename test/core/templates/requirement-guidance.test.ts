import path from 'node:path';
import { expect, it } from 'vitest';
import { loadSchema } from '../../../src/core/artifact-graph/schema.js';
import { parseDeltaSpec } from '../../../src/core/parsers/requirement-blocks.js';
import { countScenarios } from '../../../src/core/parsers/requirement-text.js';

const schema = loadSchema(path.resolve(__dirname, '../../../schemas/spec-driven/schema.yaml'));
const instruction = schema.artifacts.find(artifact => artifact.id === 'specs')?.instruction ?? '';

it('shows multiple cases of one behavior and a separate requirement for another', () => {
  const example = instruction.split('```')[1];
  expect(example).toContain('# Spec Delta');
  const { added } = parseDeltaSpec(example);
  expect(added.map(block => countScenarios(block.raw.split('\n')))).toEqual([2, 1]);
});

it('keeps existing scenarios when modifying a requirement', () => {
  expect(instruction).toContain('Keep the original heading and all scenarios');
  expect(instruction).toContain('Only split an existing requirement if the user asks');
});
