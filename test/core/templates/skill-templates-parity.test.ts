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
import { EXPLORE_STORE_SELECTION } from '../../../src/core/templates/workflows/explore.js';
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
  getExploreSkillTemplate: 'f4e7c628ea744cfb74680e2b4b7177c513ca7c6c84b6a3b6c5667cbb7057e3cc',
  getNewChangeSkillTemplate: '3ece7afd31e99476f59bd47b3411126bb087ed6bc3b3bd306b45a0dd909c09f5',
  getContinueChangeSkillTemplate: 'b5e2b34a05ed78c3534a8e79fd5e322db93569e65d78c737778544f156bc9990',
  getApplyChangeSkillTemplate: '096be1f94a227135d0ffe1e654e3823a3118ef0855e395b443e8b49ae0822cfd',
  getFfChangeSkillTemplate: '154803dc1d3e7ed9649d3a00fe84e8960b5706ee59b66831f3668adb3617ff0a',
  getSyncSpecsSkillTemplate: '03532a6a4d28a4fe756311f03e64c1fc295175dc08d11e4597b93c20f2a6e713',
  getOnboardSkillTemplate: '02b2f8072e5cd164ce4126f36db7f74e5d8862d320616d281f13f0e195860369',
  getOpsxExploreCommandTemplate: 'd20510d9fdc98acd1af7cb7adce6ae0145291f62a34766e01b9c39c77b3c2ede',
  getOpsxNewCommandTemplate: '36518dce998c4d66b5077b5482585dc9f10f3b459ee5c5c65683a5ef89414a78',
  getOpsxContinueCommandTemplate: '9e264ac87e2c787d3e0ac74d62b2769598138a796c180aee1cbba712bf3abcd3',
  getOpsxApplyCommandTemplate: '0ce9bb2c2f0fc865a335f97607b5b89745b7fcefee4dd23be6dc70834c5c1bd5',
  getOpsxFfCommandTemplate: 'e4051e66e0777f5fb181ff6162b5fbecc1c22a39c248f2761ef5f1848f70685e',
  getArchiveChangeSkillTemplate: '86544d7a48c005581883e1621b7bb4b60c1cc4afa69fa32e09cb6939845388c7',
  getBulkArchiveChangeSkillTemplate: 'a26658a66853578061c39949a987d649e384d442134df4d8298bd95f3af345d1',
  getOpsxSyncCommandTemplate: '239a050da89fe68967a875f20118b49ca0b97e8985949e0085cb71033aa4717c',
  getVerifyChangeSkillTemplate: '4cf307b270a7e759f462a19a23ec6c7986583ed1443aa1c2b2658964ded8efdb',
  getOpsxArchiveCommandTemplate: 'd3aac8e3a2ea28d2e18f31aa2f1d1445c97107ea7f48931618eddff329d9698d',
  getOpsxOnboardCommandTemplate: '799132a5d0f8a91d41473f51f1bdee667726707f67b33728708683411c364482',
  getOpsxBulkArchiveCommandTemplate: '3f8e8a94db0ec7b681d299883275ae760b4b18da20bbde6b1c5239bbf43f36ab',
  getOpsxVerifyCommandTemplate: '72ada02ac21cb28a24fa2100085cd7e206ca0c77e57cff022e5f53849a7a55b0',
  getOpsxProposeSkillTemplate: 'a26b48288eb699772fafba74205534641e44042f71b49cd8385c34f0cd36e014',
  getOpsxProposeCommandTemplate: '1b7dc9449f409f83f99591c1cc9f896f0b9ed6f447589e70b785cfbceb7e46ea',
  getFeedbackSkillTemplate: 'dabeb5e825b9349abc8156c3e7b8608f27987912a6d9bf47ef29addde6138133',
  getUpdateChangeSkillTemplate: '800d81c76b181da4db2a907dc08051434c15d027bd8c843ebd6c0e6284c48b33',
  getOpsxUpdateCommandTemplate: 'fccf064479b2bd1c6dc91c4293486ce807b5e52012334e8925ca5e7fc27d8822',
};

const EXPECTED_GENERATED_SKILL_CONTENT_HASHES: Record<string, string> = {
  'openspec-explore': 'cff5e6696dba2a1abe7187bbe9e10ac97ecc9cb28be859ded3b48b1a1f81511a',
  'openspec-new-change': 'aa56a5aeddcd506d5610f3af00795bce36ec05b7afe2de30f3d371ac33f0a718',
  'openspec-continue-change': '2e4e8f43e38c2f28effd35546f5c23fb21c43a9ec005ae213191b6eeb1e83de2',
  'openspec-apply-change': '4f51c037241c99fbe5cb8f35b2bd55e7d7af811ac70a3332acfd17645cf3e17a',
  'openspec-ff-change': '22f89145051fe9a15869696d7eeda8348f35fc93664630fb869c2803adbbf810',
  'openspec-sync-specs': 'f47a23036a2c403ae2a9e512e2f6534eadacb1ee283e6842ef7e5d9c062e1794',
  'openspec-archive-change': '21c45fcb69a45463cd67d584fdb628d4ecbffd78a194fc7f8038c0a10c833f2b',
  'openspec-bulk-archive-change': '948ebc68a5056c7a604be977eaf1c668208c46ff789825059cd104911bcf2060',
  'openspec-verify-change': '7d84fbc1851c9f50a87c31588f6710e6fe90e3b4553cb0c9d8e55effc405aff2',
  'openspec-onboard': '298ec8f33eb84d6efd987dbd82742a3daa99c570a3d08654690847a390515fbd',
  'openspec-propose': '36413186088596a722835c8f5762f07657d479e121591e77c87d84d4ba2df7bc',
  'openspec-update-change': '37bde76e999634264b51609c761916e1cd7b9252b309efc3859fbe669495bb3a',
  'openspec': '2d417f75ab63839df12fa89db2004ccd41ababba2a0f912e36e0edbc83f138e8',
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
    // Explore states its own shorter store rule, and the propose, update, sync, archive, verify and bulk-archive skills use the same one.
    for (const { template, dirName, workflowId } of getSkillTemplates().filter(({ workflowId }) => workflowId !== 'router')) {
      const content = generateSkillContent(template, 'PARITY-BASELINE');
      expect(content, dirName).toContain(
        ['explore', 'propose', 'update', 'sync', 'archive', 'verify', 'bulk-archive'].includes(workflowId) ? EXPLORE_STORE_SELECTION : STORE_SELECTION_GUIDANCE
      );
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
