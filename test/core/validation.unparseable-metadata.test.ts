import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import path from 'path';
import { Validator } from '../../src/core/validation/validator.js';
import { METADATA_FILENAME } from '../../src/utils/change-metadata.js';

const DELTA_SPEC = `## ADDED Requirements

### Requirement: User can export data
The system SHALL allow users to export their data in CSV format.

#### Scenario: Successful export
- **WHEN** user clicks "Export"
- **THEN** system downloads a CSV file
`;

describe('unparseable .openspec.yaml', () => {
  const testDir = path.join(process.cwd(), 'test-validation-unparseable-metadata-tmp');

  beforeEach(async () => {
    const capDir = path.join(testDir, 'specs', 'data-export');
    await fs.mkdir(capDir, { recursive: true });
    await fs.writeFile(path.join(capDir, 'spec.md'), DELTA_SPEC, 'utf-8');
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  async function writeMetadata(body: string): Promise<void> {
    await fs.writeFile(path.join(testDir, METADATA_FILENAME), body, 'utf-8');
  }

  function metadataErrors(report: { issues: Array<{ level: string; path: string; message: string }> }) {
    return report.issues.filter((issue) => issue.level === 'ERROR' && issue.path === METADATA_FILENAME);
  }

  it('passes a change whose metadata parses', async () => {
    await writeMetadata('schema: spec-driven\ncreated: "2026-12-03"\n');

    const report = await new Validator(true).validateChangeDeltaSpecs(testDir);

    expect(metadataErrors(report)).toHaveLength(0);
    expect(report.valid).toBe(true);
  });

  it('passes a change with no metadata file', async () => {
    const report = await new Validator(true).validateChangeDeltaSpecs(testDir);

    expect(metadataErrors(report)).toHaveLength(0);
    expect(report.valid).toBe(true);
  });

  it('fails when the metadata has a YAML syntax error', async () => {
    await writeMetadata('schema: spec-driven\ncreated: [2026-12-03\n');

    const report = await new Validator().validateChangeDeltaSpecs(testDir);
    const strictReport = await new Validator(true).validateChangeDeltaSpecs(testDir);

    expect(report.valid).toBe(false);
    expect(strictReport.valid).toBe(false);
    const errors = metadataErrors(report);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain(`Could not parse ${METADATA_FILENAME}`);
    // The parser quotes the offending source line after the first one.
    expect(errors[0].message).not.toContain('\n');
  });

  it('fails when the metadata has duplicate keys', async () => {
    await writeMetadata('schema: spec-driven\ncreated: "2026-12-03"\ncreated: "2026-12-04"\n');

    const report = await new Validator().validateChangeDeltaSpecs(testDir);

    expect(report.valid).toBe(false);
    const errors = metadataErrors(report);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain(`Could not parse ${METADATA_FILENAME}`);
  });

  it('keeps the marker error and adds no parse error when the file names skip_specs', async () => {
    await writeMetadata('schema: spec-driven\nskip_specs: true\ncreated: [2026-12-03\n');

    const report = await new Validator().validateChangeDeltaSpecs(testDir);

    const errors = metadataErrors(report);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('not valid YAML');
  });
});
