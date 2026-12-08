import { describe, expect, it } from 'vitest';

import {
  PROJECT_ROOT_GUARD,
  ROUTER_PROJECT_ROOT_GUARD,
} from '../../../src/core/templates/workflows/project-root.js';
import { STORE_SELECTION_GUIDANCE } from '../../../src/core/templates/workflows/store-selection.js';
import { getFeedbackSkillTemplate } from '../../../src/core/templates/skill-templates.js';
import {
  generateSkillContent,
  getCommandContents,
  getSkillTemplates,
} from '../../../src/core/shared/skill-generation.js';

/**
 * Regression coverage for #1645 and #2363.
 *
 * Skills and commands are installed once per machine and offered in every
 * repository, including ones that never ran `openspec init`. Nothing in the
 * CLI stops the workflow there - `openspec new change` falls back to an
 * implicit root and creates `openspec/` wherever the agent is standing - so
 * the guard has to live in the instructions themselves, in every workflow and
 * in the router skill.
 */
/**
 * Workflow skills (all deployed skills except the router) also carry
 * `STORE_SELECTION_GUIDANCE`, so the placement assertion relative to store
 * guidance applies to them rather than the router.
 */
const workflowSkills = () => getSkillTemplates().filter(({ workflowId }) => workflowId !== 'router');

const SHARED_GUARDS: ReadonlyArray<readonly [string, string]> = [
  ['workflow guard', PROJECT_ROOT_GUARD],
  ['router guard', ROUTER_PROJECT_ROOT_GUARD],
];

describe('project root guard', () => {
  /** One bullet of the no-root branch table, from its anchor to the next. */
  function branch(guard: string, anchor: string): string {
    const start = guard.indexOf(anchor);
    expect(start, `${anchor} is missing`).toBeGreaterThanOrEqual(0);
    const next = guard.indexOf('\n- ', start);
    return guard.slice(start, next === -1 ? undefined : next);
  }

  // Both workflow surfaces, rendered exactly as they ship.
  function renderedWorkflowBodies(): Array<[string, string]> {
    return [
      ...workflowSkills().map(
        ({ template, dirName }): [string, string] => [
          `skill ${dirName}`,
          generateSkillContent(template, 'PARITY-BASELINE'),
        ]
      ),
      ...getCommandContents().map(
        (entry): [string, string] => [`command ${entry.id}`, entry.body]
      ),
    ];
  }

  it('warns about an uninitialized project in every deployed skill including the router', () => {
    for (const { template, dirName, workflowId } of getSkillTemplates()) {
      const content = generateSkillContent(template, 'PARITY-BASELINE');
      const expectedGuard = workflowId === 'router' ? ROUTER_PROJECT_ROOT_GUARD : PROJECT_ROOT_GUARD;
      expect(content, dirName).toContain(expectedGuard);
    }
  });

  // #2363: the router previously carried a separate two-sentence check that
  // treated any `"root": null` as uninitialized, silently dropping OpenSpec
  // when a project declared an unregistered or malformed store. It now shares
  // the project-root check logic, runs it before project-specific routing or
  // status lookups (not gated on writes, since the router writes nothing
  // itself), and still lets general help, setup, and troubleshooting questions
  // answer directly without requiring a project root.
  it('checks the project root before routing or status lookups in the router while allowing general help (#2363)', () => {
    const router = getSkillTemplates().find(({ workflowId }) => workflowId === 'router')!;
    const instructions = router.template.instructions;
    const rendered = generateSkillContent(router.template, 'PARITY-BASELINE');

    expect(instructions).toContain(ROUTER_PROJECT_ROOT_GUARD);
    expect(rendered).toContain(ROUTER_PROJECT_ROOT_GUARD);
    expect(instructions).not.toContain('**If this project does not use OpenSpec**');
    expect(ROUTER_PROJECT_ROOT_GUARD).not.toContain('Before the first step that writes anything');
    expect(ROUTER_PROJECT_ROOT_GUARD).toContain(
      'General questions about how OpenSpec works, setup, or troubleshooting (`references/answers.md`) do not need a project root'
    );
    expect(ROUTER_PROJECT_ROOT_GUARD).toContain(
      'For project-specific requests (checking where things stand, deciding whether OpenSpec applies, or picking a workflow skill), confirm the project has a root first'
    );

    const guardStart = instructions.indexOf(ROUTER_PROJECT_ROOT_GUARD);
    const unsureStart = instructions.indexOf('**When the user is unsure**');
    const pickSkillStart = instructions.indexOf('**Pick the skill**');
    expect(guardStart).toBeGreaterThanOrEqual(0);
    expect(guardStart).toBeLessThan(unsureStart);
    expect(guardStart).toBeLessThan(pickSkillStart);
  });

  it('warns about an uninitialized project in every deployed opsx command', () => {
    for (const entry of getCommandContents()) {
      expect(entry.body, entry.id).toContain(PROJECT_ROOT_GUARD);
    }
  });

  // Feedback files a GitHub issue through `openspec feedback`; it never reads
  // or writes a root, so it ships outside both registries and carries neither
  // the store teaching nor this guard.
  it('leaves the rootless feedback skill alone', () => {
    expect(getFeedbackSkillTemplate().instructions).not.toContain('**Project check:**');
  });

  // The CLI contract behind this check - `list` reporting `root: null` instead
  // of fabricating an implicit root - is pinned in
  // test/commands/store-root-selection.test.ts.
  it('names the machine-readable signal rather than a guess', () => {
    for (const [label, guard] of SHARED_GUARDS) {
      expect(guard, label).toContain('openspec list --json');
      // A selected store is a root, so the check has to carry the flag or it
      // answers a question about the wrong directory.
      expect(guard, label).toContain('with `--store <id>` when a store is selected');
      expect(guard, label).toContain('`"root": null`');
      // An agent that reads the non-zero exit as a broken CLI is one step from
      // hand-creating `openspec/` instead, which is the failure being guarded.
      expect(guard, label).toContain(
        'also exits non-zero, which is that answer rather than a broken CLI'
      );
    }
  });

  // A store-only project whose `store:` line names a store this machine has not
  // registered (a teammate's fresh clone) also reports `root: null`, with
  // `unknown_store` or `no_registered_stores`. A stale global `defaultStore`
  // reports the same codes in unrelated repositories, so only the message
  // prefix pinned in test/core/root-selection.test.ts tells them apart. Treating
  // that project as uninitialized would silently drop OpenSpec, or offer
  // `openspec init`, in a project that is already set up.
  it('does not mistake an unregistered or malformed declared store for an uninitialized project', () => {
    for (const [label, guard] of SHARED_GUARDS) {
      expect(guard, label).toContain('starts with `Declared in`');
      expect(guard, label).toContain('`Invalid store declaration in`');
      expect(guard, label).toContain('`openspec/config.yaml` (or `config.yml`)');
      expect(guard, label).toContain('Do not treat it as uninitialized and skip the branches below');
      expect(guard, label).toContain("show the user that error's `message` and `fix`");
      expect(guard.indexOf('starts with `Declared in`'), label).toBeLessThan(
        guard.indexOf('**Auto-selected**')
      );
      expect(guard.indexOf('starts with `Declared in`'), label).toBeLessThan(
        guard.indexOf('**Explicit OpenSpec request**')
      );
      // Do not classify by status code alone: a stale global defaultStore in an
      // unrelated repo produces `no_registered_stores` or `unknown_store` too,
      // without the project-declaration message prefixes.
      expect(guard, label).not.toContain('no_openspec_root');
      expect(guard, label).not.toContain('no_registered_stores');
      expect(guard, label).not.toContain('unknown_store');
    }
  });

  // #1645 asks for the workflow to get out of the way, not to interrogate the
  // user: "if not exist it can go through the normal general propose not the
  // openspec". So the two ways of arriving here get opposite answers, and both
  // have to be pinned or the guard drifts back to one of them.
  it('gets out of the way when it selected itself', () => {
    for (const [label, guard] of SHARED_GUARDS) {
      const autoSelected = branch(guard, '**Auto-selected**');

      expect(autoSelected, label).toContain('without the user naming OpenSpec');
      expect(autoSelected, label).toContain('answer the request normally');
      // The reported bug is being asked to choose a setup path for a project the
      // user never said was an OpenSpec project.
      expect(autoSelected, label).toContain('Do not ask them to set anything up');
      expect(autoSelected, label).not.toContain('openspec init');
      expect(autoSelected, label).not.toContain('--store <id>');
    }
  });

  it('asks when the user named OpenSpec or this skill, or invoked it by name', () => {
    for (const [label, guard] of SHARED_GUARDS) {
      const explicit = branch(guard, '**Explicit OpenSpec request**');

      expect(explicit, label).toContain(
        'named OpenSpec, named this skill, or invoked this skill by name'
      );
      expect(explicit, label).toContain('ask how to proceed');
      expect(explicit, label).toContain('`openspec init`');
      expect(explicit, label).toContain('`--store <id>`');
      expect(explicit, label).toContain('continue without OpenSpec');
      expect(explicit, label).toContain('Wait for their answer');
    }
    expect(branch(PROJECT_ROOT_GUARD, '**Explicit OpenSpec request**')).toContain(
      'Stop before writing and ask how to proceed'
    );
    expect(branch(ROUTER_PROJECT_ROOT_GUARD, '**Explicit OpenSpec request**')).toContain(
      'Stop and ask how to proceed'
    );
  });

  // A slash command is an explicit invocation, so the ask branch is the one
  // that applies there. The guard ships whole into command files, which is what
  // keeps that branch reachable from a command surface.
  it('carries the explicit branch into every deployed opsx command', () => {
    for (const [label, body] of renderedWorkflowBodies()) {
      if (!label.startsWith('command ')) continue;
      expect(body, label).toContain('**Explicit OpenSpec request**');
      expect(body, label).toContain('Stop before writing and ask how to proceed');
    }
  });

  it('never lets any branch create the root as a side effect', () => {
    for (const [label, guard] of SHARED_GUARDS) {
      expect(guard, label).toContain('In both branches, never create the root as a side effect');
      expect(guard, label).toContain('do not run `openspec init` until the user asks for it');
      expect(guard, label).toContain('do not hand-create `openspec/` files');
      expect(guard, label).toContain('do not let a command create it');
    }
  });

  // A guard printed after the workflow has already scaffolded a change is no
  // guard at all, so nothing that runs a command or writes an artifact may
  // appear before it. Asserting on the text *preceding* the guard catches a
  // stray write wherever it sits - inside a fence or in bare prose - which
  // looking only at the first fenced block would miss.
  it('precedes every command block and write instruction it guards', () => {
    const writeMarkers = [
      '```', // any command block, whatever the language tag
      'openspec new change',
      'openspec archive',
      'openspec sync',
      'openspec instructions',
      'openspec validate',
    ];

    const router = getSkillTemplates().find(({ workflowId }) => workflowId === 'router')!;
    const guardedBodies: Array<[string, string, string]> = [
      ...renderedWorkflowBodies().map(
        ([label, body]): [string, string, string] => [label, body, PROJECT_ROOT_GUARD]
      ),
      [
        `skill ${router.dirName}`,
        generateSkillContent(router.template, 'PARITY-BASELINE'),
        ROUTER_PROJECT_ROOT_GUARD,
      ],
    ];

    for (const [label, body, guard] of guardedBodies) {
      const guardStart = body.indexOf(guard);
      expect(guardStart, label).toBeGreaterThanOrEqual(0);

      // A skill's YAML frontmatter is metadata a host reads to pick the skill,
      // not instructions the agent runs, so a description may quote a command
      // name without running it. Only the body after the frontmatter is guarded.
      const frontmatter = /^---\n[\s\S]*?\n---\n/.exec(body)?.[0] ?? '';
      const beforeGuard = body.slice(frontmatter.length, guardStart);
      for (const marker of writeMarkers) {
        expect(beforeGuard, `${label} runs "${marker}" before the project check`).not.toContain(
          marker
        );
      }
    }
  });

  // The guard is worthless if it sits at the end of a long workflow, so pin
  // where it lives: directly under the store-selection guidance, in the
  // header every workflow reads before it starts.
  it('sits directly under the store-selection guidance', () => {
    for (const [label, body] of renderedWorkflowBodies()) {
      const storeStart = body.indexOf(STORE_SELECTION_GUIDANCE);
      expect(storeStart, label).toBeGreaterThanOrEqual(0);
      expect(body.indexOf(PROJECT_ROOT_GUARD), label).toBe(
        storeStart + STORE_SELECTION_GUIDANCE.length + '\n\n'.length
      );
    }
  });

  // The other half of #1645: a host picks skills by description, so a
  // description that never says "OpenSpec" reads as a generic offer to
  // explore or propose and wins in repositories that have no OpenSpec at all.
  it('scopes every deployed skill description to OpenSpec', () => {
    for (const { template, dirName } of getSkillTemplates()) {
      expect(template.description, dirName).toContain('OpenSpec');
    }
  });
});
