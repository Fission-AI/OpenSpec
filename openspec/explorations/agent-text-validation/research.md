# Outside evidence

What other people have measured, as of 2026-12-03. "Read" means the primary page was opened. "Summary" means only a search summary was seen, so treat it as a lead.

The short version: controlled studies find that repository context files do not measurably raise success and do raise cost. Nobody has published a controlled test of spec-driven tools against plain prompting, and nobody has rerun the context-file studies on the newest models.

## Context files (AGENTS.md, CLAUDE.md)

| Finding | Kind | Source |
|---|---|---|
| Generated context files changed success by about -0.5 to -2 points (not significant) and raised cost 20 to 23%. Developer-written files: +2.4 points (not significant). 438 tasks, Sonnet 4.5, GPT-5.2, Qwen. | Controlled study, read | [Gloaguen et al., arXiv 2602.11988 v3](https://arxiv.org/html/2602.11988) |
| Same study: codebase overviews did not get agents to the right files sooner. Instructions were followed when present. With all other docs deleted, generated files helped by 2.7 points, so they mostly repeat existing docs. | Controlled study, read | Same |
| AGENTS.md cut median runtime 28.6% on 124 PRs. Success was not measured. Codex only. | Paired runs, summary | [Lulla et al., arXiv 2601.20404](https://arxiv.org/abs/2601.20404) |
| No measurable correctness effect over 288 runs on 17 tasks. Can only rule out effects above 10 to 15 points. | Small replication, abstract read | [Khatri, arXiv 2607.27250](https://arxiv.org/abs/2607.27250) |
| File size, instruction position and structure did not change adherence over 1,650 sessions. | Single-author study, abstract read | [McMillan, arXiv 2605.10039](https://arxiv.org/abs/2605.10039) |

## Spec-driven development

| Finding | Kind | Source |
|---|---|---|
| No independent controlled comparison of spec-driven tools against plan mode or direct prompting was found. | Gap | |
| Merge rate on 50 private tickets: OpenSpec 84%, Kiro 82%, Spec Kit 80%, no spec 72%, with stated noise of 10 points. No-spec was fastest. Gains sat in multi-file features, none in bug fixes. | Vendor benchmark, read | [Uvik, 2026-10-15](https://uvik.net/blog/spec-driven-development-benchmark/) |
| 88,052 PRs: PRs with a linked spec or ticket had no fewer defects. No repo in the sample committed spec-tool output, so this does not test OpenSpec. | Observational, read | [Hill, ESEM 2026](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ESEM.2026.84) |
| 21 interviews: teams use specs selectively, mostly for new features, and say implementation detail in specs decays. | Qualitative, abstract read | [Agarwal et al., arXiv 2608.25202](https://arxiv.org/abs/2608.25202) |
| Specs are overkill for small tasks and tedious to review. | Opinion on 2025 tools, read | [Böckeler, martinfowler.com](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html) |

## Skills, retrieval and wording

| Finding | Kind | Source |
|---|---|---|
| Curated skills raised task success by 16 points on average, self-generated skills by about -1.3. Software engineering gained least (about 4.5). Focused skills beat exhaustive ones. | Benchmark, abstract read | [SkillsBench, arXiv 2602.12670](https://arxiv.org/abs/2602.12670) |
| A docs index always in context scored 100% where a skill scored 53%, because the skill was never invoked in 56% of runs. Tasks used APIs missing from training data. | Vendor eval, read | [Vercel, 2026-01-27](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals) |
| Newer Claude models over-apply emphatic instructions, and carried-over "verify everything" instructions cause over-verification. | Vendor guidance, no data, read | [Anthropic prompting guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) |

## Checks instead of prose

| Finding | Kind | Source |
|---|---|---|
| One large AGENTS.md failed and was replaced by a 100-line table of contents plus linters whose error messages carry the fix. | Vendor anecdote, read | [OpenAI harness engineering](https://openai.com/index/harness-engineering/) |
| Telling agents to write or not write tests changed resolution by 0 to 13 of 500 tasks and changed cost a lot. | Controlled study, read | [Chen et al., arXiv 2602.07900](https://arxiv.org/abs/2602.07900) |
| Pointing the agent at the affected tests helped, and test-first procedure text alone raised regressions. | Small study, summary | TDAD, arXiv 2603.17973 |

## What we could not confirm

- A "pre-registered 840-implementation" Spec Kit versus OpenSpec study appeared in one search summary and could not be found.
- No study covers Opus 5 or GPT-6 class models. The direction in the older work is that newer models need less prose, but that is a trend line and not a measurement.
