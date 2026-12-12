import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  type SkillTemplate,
  getApplyChangeSkillTemplate,
  getArchiveChangeSkillTemplate,
  getBulkArchiveChangeSkillTemplate,
  getContinueChangeSkillTemplate,
  getExploreSkillTemplate,
  getFeedbackSkillTemplate,
  getFfChangeSkillTemplate,
  getNewChangeSkillTemplate,
  getOnboardSkillTemplate,
  getOpsxApplyCommandTemplate,
  getOpsxArchiveCommandTemplate,
  getOpsxBulkArchiveCommandTemplate,
  getOpsxContinueCommandTemplate,
  getOpsxExploreCommandTemplate,
  getOpsxFfCommandTemplate,
  getOpsxNewCommandTemplate,
  getOpsxOnboardCommandTemplate,
  getOpsxSyncCommandTemplate,
  getOpsxProposeCommandTemplate,
  getOpsxProposeSkillTemplate,
  getOpsxUpdateCommandTemplate,
  getRouterSkillTemplate,
  getOpsxVerifyCommandTemplate,
  getSyncSpecsSkillTemplate,
  getUpdateChangeSkillTemplate,
  getVerifyChangeSkillTemplate,
} from '../../../src/core/templates/skill-templates.js';
import {
  generateSkillContent,
  generateSkillFiles,
  getSkillTemplates,
} from '../../../src/core/shared/skill-generation.js';
import { STORE_SELECTION_GUIDANCE } from '../../../src/core/templates/workflows/store-selection.js';
import { parseSchema } from '../../../src/core/artifact-graph/schema.js';

/**
 * The title `spec-driven` gives each artifact, read from the packaged templates
 * so guidance and template cannot drift apart.
 */
function specDrivenTitles(): Record<string, string> {
  const schemaDir = path.join(__dirname, '..', '..', '..', 'schemas', 'spec-driven');
  const schema = parseSchema(fs.readFileSync(path.join(schemaDir, 'schema.yaml'), 'utf-8'));

  return Object.fromEntries(
    schema.artifacts.map((artifact) => [
      artifact.id,
      fs
        .readFileSync(path.join(schemaDir, 'templates', artifact.template), 'utf-8')
        .replace(/\r\n?/g, '\n')
        .split('\n')[0],
    ])
  );
}

const EXPECTED_FUNCTION_HASHES: Record<string, string> = {
  getExploreSkillTemplate: 'cb0b69b73cccd3ceb6b98b73b4cccfb6673c3d8641447af404c02106663dacca',
  getNewChangeSkillTemplate: '3ece7afd31e99476f59bd47b3411126bb087ed6bc3b3bd306b45a0dd909c09f5',
  getContinueChangeSkillTemplate: '9ee22d514870de81b9f79f73ea52ce98be51d5dcd994f75fbd1a38053616161a',
  getApplyChangeSkillTemplate: '7cee873c5b6fba6b02e776ce734223d215d875201d4f5eb5b397e8d017c83638',
  getFfChangeSkillTemplate: '6f4972ef5cac97a72dc2d1d03645624353983ff72653c4ac9f6306a22f1ed951',
  getSyncSpecsSkillTemplate: '2654e517ff6e3b6329141048d4908b41c71523fdc6d22f1d2db85ed073ec7f7d',
  getOnboardSkillTemplate: '7b5ac3dc47461de75b7a9723be0c6e4d62f4e8f2d755272d5373f312a946d203',
  getOpsxExploreCommandTemplate: 'ae28ffe4a9199c85ba5cb49964deb488d0c1d8554f5ecc14abc3b901d6ec232f',
  getOpsxNewCommandTemplate: '36518dce998c4d66b5077b5482585dc9f10f3b459ee5c5c65683a5ef89414a78',
  getOpsxContinueCommandTemplate: 'b346e99c0e750b8983ca2d4a6fa0731729c771e860bd2b6aab9f4857258e8827',
  getOpsxApplyCommandTemplate: '9bb5571246b0624ceb8a5ec46b9abc46166c22a096dd115fa2635b3c36470d7f',
  getOpsxFfCommandTemplate: '133634fe10fa2f8b9c80d13967a1f85afb3fa7069822ca420ce9af65b8c84d9a',
  getArchiveChangeSkillTemplate: '74dfdaf48b9111c75c6c2fb58cde4882ac8bc87c283d60c1aad9a68a11c0b241',
  getBulkArchiveChangeSkillTemplate: '8359776d53ef1af96dc739f9adcbcd61d78a9239891772ab6b38baa08fc76336',
  getOpsxSyncCommandTemplate: '9f7c638de481622f8082025b8ae8cda46db9bc2be5568407bb051fd471ff1696',
  getVerifyChangeSkillTemplate: '49e822892fce715f7a0ee1995610bd506e28c9fbb88fecb790093c1b6308ee5e',
  getOpsxArchiveCommandTemplate: 'f249cabc3c1d9d3491e88bf85be6a321bb15ff50f5cb8eee32397c4b5a460b78',
  getOpsxOnboardCommandTemplate: 'd7a200059eeea060a7e0d8d3babb966516eb53526ccc5f6ee1b481612eba0ae9',
  getOpsxBulkArchiveCommandTemplate: '2546e59147a8cfbfe0309847eac17cd3fc8545abd16b3fe5616cdc32ed7cce2b',
  getOpsxVerifyCommandTemplate: 'baf1e57ae7910f3ff1f2ff17a9e94ac86f9c7ae993300e306816f940c4848fac',
  getOpsxProposeSkillTemplate: '9cc754423b672d6f9ff176bd76d802b287109be71d1dabb048da050aa4239dc7',
  getOpsxProposeCommandTemplate: 'f44db91d169ede72d7e89d720b73ab78e3b2282965e0fd5457ac30e110a2a804',
  getFeedbackSkillTemplate: 'dabeb5e825b9349abc8156c3e7b8608f27987912a6d9bf47ef29addde6138133',
  getUpdateChangeSkillTemplate: '13a333f2387f6f9cb75d90535d7d1e0187dff93457b08333311f3adb8a33e728',
  getOpsxUpdateCommandTemplate: 'e46f197ad3889328d85df0c142ff9e64ba363041cd4cb0c8a1efe5473a97fa78',
};

const EXPECTED_GENERATED_SKILL_CONTENT_HASHES: Record<string, string> = {
  'openspec-explore': '21f96d8b48c469408404934f9bd20e08f2ebbf0acd1c7ff498c2b9eef0677abb',
  'openspec-new-change': 'aa56a5aeddcd506d5610f3af00795bce36ec05b7afe2de30f3d371ac33f0a718',
  'openspec-continue-change': 'b89ed37e7a6314e8dbfd132a81194366f62c3e6d58216e982e497fb4f8fa9838',
  'openspec-apply-change': '76da94cf1d6a60c77d6724b6b9ab9330b618f62ad8f134602f4552ed9d98b2e5',
  'openspec-ff-change': '4601ab854e3dc641cce0dea7118321e4c186abd598c3e3f2e489166113e0f472',
  'openspec-sync-specs': 'fa9c1dab2cb48a479863cedb60f637a309717283306887c685aa80926821a293',
  'openspec-archive-change': '8ddc16e0880e36e581d0db6a41861d53f29ca1f2c8f341e7e901a9b80b471d09',
  'openspec-bulk-archive-change': 'c90d1f6a1a8c64baeb77ca22c02a46152f488d1852b91663ba2b239766802170',
  'openspec-verify-change': '2bef9084d322bc76e0ba2e27ef6112322f17dfe0c0769941a9c6edfe520970b4',
  'openspec-onboard': '3af9c7cdf3f0b44a303e8106a29ec3a22ad728186367b2f9bb1905342eb08622',
  'openspec-propose': '0fea940d7090da41d84b545efceb61b9d72b24f0bdac375091f67a7579833f7c',
  'openspec-update-change': 'd6a9098d3481544e4f04c3b0dd4c9dfe1ae05b71b53b3ff8d4d1289b930683a5',
  'openspec': 'f25f71677ff78664d05adb7a8a9f6814fdad44e9cf5dc91cea7f162a8b4f097d',
};

// Intentionally excludes getFeedbackSkillTemplate: this list only models templates
// deployed via generateSkillContent, while feedback is covered in function payload parity.
const GENERATED_SKILL_FACTORIES: Array<[string, () => SkillTemplate]> = [
  ['openspec-explore', getExploreSkillTemplate],
  ['openspec-new-change', getNewChangeSkillTemplate],
  ['openspec-continue-change', getContinueChangeSkillTemplate],
  ['openspec-apply-change', getApplyChangeSkillTemplate],
  ['openspec-ff-change', getFfChangeSkillTemplate],
  ['openspec-sync-specs', getSyncSpecsSkillTemplate],
  ['openspec-archive-change', getArchiveChangeSkillTemplate],
  ['openspec-bulk-archive-change', getBulkArchiveChangeSkillTemplate],
  ['openspec-verify-change', getVerifyChangeSkillTemplate],
  ['openspec-onboard', getOnboardSkillTemplate],
  ['openspec-propose', getOpsxProposeSkillTemplate],
  ['openspec-update-change', getUpdateChangeSkillTemplate],
  ['openspec', getRouterSkillTemplate],
];

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`);

    return `{${entries.join(',')}}`;
  }

  return JSON.stringify(value);
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('skill templates split parity', () => {
  it('preserves all template function payloads exactly', () => {
    const functionFactories: Record<string, () => unknown> = {
      getExploreSkillTemplate,
      getNewChangeSkillTemplate,
      getContinueChangeSkillTemplate,
      getApplyChangeSkillTemplate,
      getFfChangeSkillTemplate,
      getSyncSpecsSkillTemplate,
      getOnboardSkillTemplate,
      getOpsxExploreCommandTemplate,
      getOpsxNewCommandTemplate,
      getOpsxContinueCommandTemplate,
      getOpsxApplyCommandTemplate,
      getOpsxFfCommandTemplate,
      getArchiveChangeSkillTemplate,
      getBulkArchiveChangeSkillTemplate,
      getOpsxSyncCommandTemplate,
      getVerifyChangeSkillTemplate,
      getOpsxArchiveCommandTemplate,
      getOpsxOnboardCommandTemplate,
      getOpsxBulkArchiveCommandTemplate,
      getOpsxVerifyCommandTemplate,
      getOpsxProposeSkillTemplate,
      getOpsxProposeCommandTemplate,
      getFeedbackSkillTemplate,
      getUpdateChangeSkillTemplate,
      getOpsxUpdateCommandTemplate,
    };

    const actualHashes = Object.fromEntries(
      Object.entries(functionFactories).map(([name, fn]) => [name, hash(stableStringify(fn()))])
    );

    expect(actualHashes).toEqual(EXPECTED_FUNCTION_HASHES);
  });

  it('preserves generated skill file content exactly', () => {
    const actualHashes = Object.fromEntries(
      GENERATED_SKILL_FACTORIES.map(([dirName, createTemplate]) => [
        dirName,
        // SKILL.md records a digest of the skill's references, so this covers them too.
        hash(generateSkillFiles(createTemplate(), 'PARITY-BASELINE').get('SKILL.md')!),
      ])
    );

    expect(actualHashes).toEqual(EXPECTED_GENERATED_SKILL_CONTENT_HASHES);
  });

  // The assertion above only compares the skills this file already lists, so a
  // workflow added to getSkillTemplates() but never pinned here would ship with
  // no golden hash and nothing would fail. Pin the registry itself.
  it('pins every skill the production registry deploys', () => {
    const pinned = GENERATED_SKILL_FACTORIES.map(([dirName]) => dirName).sort();
    const deployed = getSkillTemplates().map(({ dirName }) => dirName).sort();

    expect(pinned, 'add the new skill to GENERATED_SKILL_FACTORIES and EXPECTED_GENERATED_SKILL_CONTENT_HASHES').toEqual(deployed);
  });

  // Iterating the production registries (not a local list) means a newly
  // added workflow is covered automatically; the full-constant containment
  // check fails if any template's interpolation drifts.
  it('teaches store selection in every deployed skill template', () => {
    // The router only reads, and names `--store` on the commands it runs.
    for (const { template, dirName } of getSkillTemplates().filter(({ workflowId }) => workflowId !== 'router')) {
      const content = generateSkillContent(template, 'PARITY-BASELINE');
      expect(content, dirName).toContain(STORE_SELECTION_GUIDANCE);
    }
  });

  // Auto-approve the OpenSpec CLI: every generated skill carries
  // `allowed-tools: Bash(openspec:*)` so agents that honor it stop prompting
  // on each `openspec` call. Iterating the registry covers new skills too.
  it('pre-approves the openspec CLI via allowed-tools in every deployed skill', () => {
    for (const { template, dirName } of getSkillTemplates()) {
      const content = generateSkillContent(template, 'PARITY-BASELINE');
      expect(content, dirName).toContain('allowed-tools: Bash(openspec:*)');
    }
  });

  // Guidance that tells an agent to run `openspec archive` has to pass
  // --yes: the agent cannot answer the confirmation prompts from a tool
  // call, so the bare command aborts (#1479). A golden hash proves the
  // generated file matches its source, never that the source is right, so
  // pin the flag itself.
  it('passes --yes wherever it tells an agent to run openspec archive (#1479)', () => {
    // Sweep the whole corpus, not just the one template that has such an
    // invocation today: the point is to catch the next one.
    const corpus: Array<[string, string]> = getSkillTemplates().map(
      ({ dirName, template }) => [dirName, template.instructions] as [string, string]
    );

    // Only runnable invocations count: prose that merely names the command
    // ("same rule as `openspec archive`") has nothing to confirm, and it is
    // always mid-sentence, so requiring the command to open the line
    // separates the two. Everything a runnable line may legitimately carry in
    // front of the command is allowed, because each of these hid an
    // invocation from an earlier, stricter version of this check: indentation,
    // a list marker, a shell prompt, and a global flag between `openspec` and
    // `archive`. Tokenised rather than pattern-matched - the regex this
    // replaces needed nested quantifiers to accept the flags, which is a ReDoS
    // shape even in a test.
    function archiveInvocations(text: string): string[] {
      return text.split('\n').filter((line) => {
        const bare = line
          .trimStart()
          .replace(/^(?:[-*+]|\d+\.)[ \t]+/, '')
          .replace(/^\$[ \t]+/, '');
        const tokens = bare.split(/\s+/).filter(Boolean);
        if (tokens[0] !== 'openspec') return false;
        const archiveAt = tokens.indexOf('archive');
        if (archiveAt < 1) return false;
        // Anything between `openspec` and `archive` has to be a global flag or
        // one's value, or this is a different subcommand that merely mentions
        // the word (`openspec list archive`).
        return tokens
          .slice(1, archiveAt)
          .every((token, i, before) => token.startsWith('-') || !!before[i - 1]?.startsWith('-'));
      });
    }

    let total = 0;
    for (const [id, text] of corpus) {
      const invocations = archiveInvocations(text);
      total += invocations.length;
      for (const invocation of invocations) {
        expect(invocation.trim(), id).toContain('--yes');
      }
    }

    // No template runs `openspec archive`: skills archive through the archive
    // workflow. Check the sweep on a sample so it can't pass vacuously.
    expect(total).toBe(0);
    expect(archiveInvocations('  - $ openspec --no-color archive "x"')).toHaveLength(1);
  });
});

describe('workflow guidance matches the packaged templates (#1138)', () => {
  // Onboard drafts each artifact in the conversation and then saves what it
  // drafted, so a preview missing the template's title writes an untitled file
  // no matter what the template says.
  it('shows every artifact title in the onboarding walkthrough', () => {
    const titles = specDrivenTitles();
    const text = getOnboardSkillTemplate().instructions;

    for (const artifactId of ['proposal', 'specs', 'design', 'tasks']) {
      expect(text, artifactId).toContain(`\n${titles[artifactId]}\n`);
    }
  });
});
