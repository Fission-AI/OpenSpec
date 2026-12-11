import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// A matrix entry can run part of a test suite with `shard: <index>/<total>`,
// so a slow platform is split across runners. A missing shard would skip part
// of the suite while every job still passes, so each split must list all of
// its shards, and the test command must be given the shard.
function readWorkflow(name: string): Record<string, any> {
  return parse(fs.readFileSync(path.join(process.cwd(), '.github/workflows', name), 'utf8'));
}

type Entry = Record<string, any>;

const splits: Array<{ name: string; job: Entry; platform: (entry: Entry) => string; command: string }> = [
  {
    name: 'ci.yml tests',
    job: readWorkflow('ci.yml').jobs.test_matrix,
    platform: (entry) => `${entry.os} node ${entry.node}`,
    command: "format('--shard={0}', matrix.shard)",
  },
  {
    name: 'binaries.yml verification',
    job: readWorkflow('binaries.yml').jobs.verify,
    platform: (entry) => entry.asset,
    command: '${SHARD:+"--shard=$SHARD"}',
  },
];

describe.each(splits)('CI test shards: $name', ({ job, platform, command }) => {
  const entries: Entry[] = job.strategy.matrix.include;
  const sharded = entries.filter((entry) => entry.shard !== undefined);

  it('lists every shard of each split exactly once', () => {
    const shardsByPlatform = new Map<string, string[]>();
    for (const entry of sharded) {
      shardsByPlatform.set(platform(entry), [...(shardsByPlatform.get(platform(entry)) ?? []), entry.shard]);
    }

    expect(shardsByPlatform.size).toBeGreaterThan(0);
    for (const [name, shards] of shardsByPlatform) {
      const total = shards.length;
      const expected = Array.from({ length: total }, (_, index) => `${index + 1}/${total}`);
      expect([...shards].sort(), name).toEqual(expected);
    }
  });

  it('does not run a platform both whole and in shards', () => {
    const shardedPlatforms = new Set(sharded.map(platform));
    for (const entry of entries) {
      if (entry.shard !== undefined) continue;
      expect(shardedPlatforms.has(platform(entry)), platform(entry)).toBe(false);
    }
  });

  it('passes the shard to the test command', () => {
    const commands = job.steps.map((step: any) => step.run ?? '').join('\n');
    expect(commands).toContain(command);
    expect(JSON.stringify(job)).toContain('matrix.shard');
  });
});
