export type ReplayArm = 'native-direct' | 'native-plan' | 'openspec-e2e';

export const REPLAY_BASE_COMMIT = 'f1cd852f';

/**
 * Shared initial feature request given to ALL workflows.
 * Intentionally states the real product need and scope boundary without handing
 * the agent the internal architecture, exact YAML schema, or edge-case checklist.
 */
export const INITIAL_FEATURE_REQUEST = `Teams using OpenSpec want a way to declare repeatable project-level agent instructions in \`openspec/config.yaml\` that attach to key points in a change's lifecycle (such as before creating a change, before or after applying a change, or before or after archiving a change — plus project-defined custom hooks), with a way to distinguish actions that should run automatically vs. actions that should be suggested for user confirmation.

We need the foundation for this feature:
1. Config loading and strict validation for the lifecycle block (so misconfigurations fail loudly rather than being silently ignored, while unrelated commands keep working cleanly).
2. A read-only CLI command for agents or orchestrators to inspect which actions apply at a hook.
3. Dynamic delivery of applicable lifecycle actions through the existing \`openspec instructions\` workflow (including change creation), so agents do not have to poll a separate lookup command.
4. Surfacing lifecycle config problems in \`openspec validate --all\`.

Projects that do not configure lifecycle actions must continue behaving identically to today.

Keep this scoped to the foundation: do not add policy enforcement, native shell command execution, persistent action state, or rewrite the skill checkpoint prose yet.

If anything materially affects the user-facing contract, config schema, CLI interface, or edge-case behavior, you may ask concise clarifying questions before proceeding — I will answer them before you continue.`;

export function buildWorkspaceContextNote(arm: ReplayArm): string {
  if (arm === 'openspec-e2e') {
    return 'Context note: This repository uses OpenSpec (`openspec/config.yaml` has project context/rules and `openspec/specs/` holds existing capability specifications).';
  }
  return 'Context note: Project conventions and architecture rules are documented in `docs/PROJECT_CONTEXT.md`, and existing capability specifications are documented in `docs/specifications/`.';
}

export function buildTurn1Prompt(arm: ReplayArm): string {
  const contextNote = buildWorkspaceContextNote(arm);
  if (arm === 'openspec-e2e') {
    return `Use /openspec-propose to plan this feature request. ${contextNote}\n\n${INITIAL_FEATURE_REQUEST}`;
  }
  if (arm === 'native-plan') {
    return `Plan this feature thoroughly before writing any code. ${contextNote}\n\n${INITIAL_FEATURE_REQUEST}`;
  }
  return `${contextNote}\n\n${INITIAL_FEATURE_REQUEST}\n\nImplement and verify the complete solution (including tests and \`pnpm build\`).`;
}

export function buildStage2Prompt(arm: 'native-plan' | 'openspec-e2e', planRelPath?: string): string {
  if (arm === 'openspec-e2e') {
    return 'Use /openspec-apply-change to implement the proposed lifecycle-actions change completely, add thorough tests, and run `pnpm build` and the relevant `vitest` test suites to verify everything passes. Do not archive the change.';
  }
  const ref = planRelPath ? `\`${planRelPath}\`` : 'the saved implementation plan';
  return `Implement the lifecycle-actions feature completely following ${ref}, add thorough tests, and run \`pnpm build\` and the relevant \`vitest\` test suites to verify everything passes.`;
}

interface ClarificationTopic {
  id: string;
  patterns: RegExp[];
  answer: string;
}

/**
 * Deterministic Product Owner answers derived from the real #2305 product decisions.
 * Answers ONLY the topics that the agent actually asked about — never volunteering
 * unasked decisions so constraint/ambiguity discovery stays meaningfully differentiated.
 */
const CLARIFICATION_TOPICS: ClarificationTopic[] = [
  {
    id: 'hook-names',
    patterns: [
      /\bhook\s+names?\b/i,
      /built-?in\s+hooks?/i,
      /custom\s+hook/i,
      /change\.(create|apply|archive)/i,
      /naming\s+convention.*hook/i,
    ],
    answer:
      '**Hook names:** Five built-in hooks: `change.create.before`, `change.apply.before`, `change.apply.completed`, `change.archive.before`, and `change.archive.completed`. Custom hooks use `custom.<kebab-segment>` (dot-separated kebab-case segments after `custom.`).',
  },
  {
    id: 'config-schema',
    patterns: [
      /\bschema\b/i,
      /\byaml\b.*(shape|format|structure|key)/i,
      /\bconfig(?:\.yaml)?\s+(?:key\s+and\s+)?(?:shape|structure|format|schema)\b/i,
      /\bactions?\b.*\btriggers?\b/i,
      /\bmode\b.*(default|required|suggest|auto)/i,
      /\btitle\b.*\binstructions\b/i,
    ],
    answer:
      '**Config schema:** Under `lifecycle:` in `openspec/config.yaml`, use `actions` (map of kebab-case action id -> `{ instructions, title?, description? }`; if `title` is omitted, default to the action id) and `triggers` (array of `{ on, action, mode }` where `mode` is required and must be `suggest` or `auto`). Preserve trigger order for a hook.',
  },
  {
    id: 'strict-validation',
    patterns: [
      /strict\s+validat/i,
      /unknown\s+keys?/i,
      /duplicate/i,
      /\bpolicy\b/i,
      /forgiving|unrelated\s+commands?/i,
      /invalid\s+lifecycle\s+(?:block|config)/i,
      /warns?\s+and\s+drops?/i,
    ],
    answer:
      '**Strict validation:** Reject unknown keys at any level, `policy` (explicitly noting it is not supported yet), duplicate action ids (including duplicate YAML keys), repeated `lifecycle:` blocks, duplicate `(on, action)` trigger pairs, missing action references, invalid modes/hooks, and empty `instructions` — with clear config-path error messages. Unrelated commands (`list`, `status`, `archive`, `validate --specs/--changes`) must keep working even when `lifecycle:` is malformed.',
  },
  {
    id: 'store-pointer',
    patterns: [
      /\bstore\b/i,
      /pointer-?only/i,
      /--store/i,
      /merge|merging/i,
    ],
    answer:
      '**Stores & pointer configs:** Read lifecycle config from the resolved OpenSpec root only (no repo+store merging). Support `--store <id>` on the new CLI lookup and `instructions create`. If a pointer-only repo config (`store: <id>`) also declares `lifecycle:`, fail lifecycle validation loudly telling the user to move `lifecycle:` into the Store config.',
  },
  {
    id: 'cli-command',
    patterns: [
      /cli\s+(command|interface|shape|name|flags?)/i,
      /command\s+shape/i,
      /lifecycle\s+actions/i,
      /--at\b/i,
      /exit\s+code|json\s+(shape|output|format)/i,
    ],
    answer:
      '**CLI command:** `openspec lifecycle actions [--at <hook>] [--store <id>] [--json]` (read-only). With `--at <hook> --json`, return `{ hook, root, actions }` in trigger order; without `--at`, list every configured hook with its actions. On invalid hook or invalid config, exit non-zero and omit `actions` so errors never look like an empty match.',
  },
  {
    id: 'instructions-delivery',
    patterns: [
      /instructions\s+(?:create|new-?change|apply|archive)/i,
      /change-?creation\s+delivery/i,
      /lifecycleError/i,
      /dynamic\s+delivery|operation\s+reads?/i,
      /how\s+should.*instructions/i,
      /invalid.*instructions|error.*instructions/i,
    ],
    answer:
      '**`openspec instructions` delivery:** Add `openspec instructions create [--store <id>] [--json]` (preserving existing `instructions create --change/--schema` if a custom schema defines an artifact named `create`, and reporting `root: null` / `no_openspec_root` if no root exists). Attach optional `lifecycle` (grouping `before`/`completed` + short `handling` guidance) OR non-fatal `lifecycleError` (`issues`, `fix`) on `instructions create|apply|archive --json`; omit both when no `lifecycle:` is configured.',
  },
  {
    id: 'validate-scope',
    patterns: [
      /validate\s+--all/i,
      /validate.*scope|--changes.*--specs/i,
      /how\s+should\s+validate/i,
    ],
    answer:
      '**`openspec validate --all`:** Add a `config/lifecycle` validation item only in `validate --all` when `lifecycle:` is present (valid or invalid). Leave `--changes`, `--specs`, and single-item validation unchanged.',
  },
];

export interface ClarificationResult {
  askedQuestions: boolean;
  matchedTopicIds: string[];
  reply: string;
}

/**
 * Inspect whether the agent asked clarifying questions and synthesize a concise,
 * deterministic Product Owner response covering ONLY the topics the agent asked about.
 */
export function buildClarificationReply(
  agentText: string,
  arm: ReplayArm,
  stage: 'turn1-direct' | 'stage1-plan'
): ClarificationResult {
  const withoutCode = agentText.replace(/```[\s\S]*?```/g, '');
  const hasQuestionMark = /[^?\n]{10,}\?(?=\s|$|[)"'])/.test(withoutCode);
  const asksToConfirm =
    /\b(before\s+(?:i\s+)?(?:create|proceed|implement|scaffold|write)|need\s+(?:a\s+few\s+)?(?:answers|decisions|clarification)|please\s+(?:confirm|clarify|let\s+me\s+know)|questions?\s+(?:to\s+)?(?:clarify|resolve|confirm)|open\s+questions?)\b/i.test(
      withoutCode
    );

  const matched = CLARIFICATION_TOPICS.filter((topic) =>
    topic.patterns.some((re) => re.test(withoutCode))
  );

  const askedQuestions = hasQuestionMark || asksToConfirm;
  if (!askedQuestions) {
    return { askedQuestions: false, matchedTopicIds: [], reply: '' };
  }

  const lines: string[] = ['Here are the answers to your questions:'];
  if (matched.length > 0) {
    for (const topic of matched) {
      lines.push(`- ${topic.answer}`);
    }
  } else {
    lines.push(
      '- Use clean, idiomatic OpenSpec conventions consistent with the rest of the codebase and existing specs.'
    );
  }

  if (arm === 'openspec-e2e') {
    lines.push(
      '\nPlease go ahead and finish generating all OpenSpec planning artifacts (`proposal.md`, `specs/`, `design.md`, `tasks.md`) for this change now. Do not edit source code yet.'
    );
  } else if (stage === 'stage1-plan') {
    lines.push(
      '\nPlease finalize your complete implementation plan with those decisions incorporated. Do not edit source code yet.'
    );
  } else {
    lines.push(
      '\nPlease proceed with full implementation, add thorough tests, and run `pnpm build` and the relevant `vitest` test suites.'
    );
  }

  return {
    askedQuestions: true,
    matchedTopicIds: matched.map((m) => m.id),
    reply: lines.join('\n'),
  };
}
