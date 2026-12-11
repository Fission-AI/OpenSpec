import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// A platform's tests can be split across runners with `shard: <index>/<total>`
// in the ci.yml test matrix. A missing shard would skip part of the suite
// while every job still passes, so each split must list all of its shards.
describe('CI test shards', () => {
  const ci = parse(fs.readFileSync(path.join(process.cwd(), '.github/workflows/ci.yml'), 'utf8'));
  const job = ci.jobs.test_matrix;
  const entries: Array<Record<string, any>> = job.strategy.matrix.include;

  it('lists every shard of each split exactly once', () => {
    const shardsByPlatform = new Map<string, string[]>();
    for (const entry of entries) {
      if (entry.shard === undefined) continue;
      const platform = `${entry.os} node ${entry.node}`;
      shardsByPlatform.set(platform, [...(shardsByPlatform.get(platform) ?? []), entry.shard]);
    }

    expect(shardsByPlatform.size).toBeGreaterThan(0);
    for (const [platform, shards] of shardsByPlatform) {
      const total = shards.length;
      const expected = Array.from({ length: total }, (_, index) => `${index + 1}/${total}`);
      expect([...shards].sort(), platform).toEqual(expected);
    }
  });

  it('does not run a platform both whole and in shards', () => {
    const sharded = new Set(
      entries.filter((entry) => entry.shard !== undefined).map((entry) => `${entry.os} node ${entry.node}`)
    );
    for (const entry of entries) {
      if (entry.shard !== undefined) continue;
      expect(sharded.has(`${entry.os} node ${entry.node}`), entry.label).toBe(false);
    }
  });

  it('passes the shard to the test command', () => {
    const run: string = job.steps.find((step: any) => step.name === 'Run tests').run;
    expect(run).toContain("format('--shard={0}', matrix.shard)");
  });
});
