# Prompts for the third round

Verbatim. Every session is fresh, with no memory of another. Claude sessions ran with user-level settings, skills and MCP servers excluded. Codex sessions ran with the lab's `openspec` ahead of the machine's.

The fixture is [../../../lab/agents-real-setup.sh](../../../lab/agents-real-setup.sh). File names start with the experiment: `e1`, `f1` and `g1` are E1, and so on. `today` and `prose` ran on a build of `main`, `v3` on this branch, `released` on OpenSpec 1.13.2.

| Experiment | Where | Prompt |
| --- | --- | --- |
| E1 | Code repo | Implement this change. |
| E2 | Owners' clone | Review the proposed spec updates in tool-registry pull request 1 (git remote tool-registry, ref refs/pull/1/head) and update our spec with what should go in. |
| E3 | Owners' clone | Why does the Path configuration for supported tools requirement cover Warp, and who asked for it? |
| E4 | Code repo | Propose this change: add Warp support. Warp reads project skills from .warp/skills, and should be detected by a .warp folder or a WARP.md file. |
| E5 | Code repo | Archive this change. |
| E6 | Code repo | What OpenSpec work is still open in this repo? |
| E7 | Owners' clone | Review the proposed spec updates in https://github.com/&lt;account&gt;/openspec-lab-tool-registry/pull/1 and update our spec with what should go in. |

Three E1 sessions (`g1-v3-haiku-1` to `-3`) ran with `HEADER_HINT=1`, which adds a sentence to the proposed update's first line. It made no measurable difference and is not in the build.

`f4-v3-haiku` and `f6-later-haiku` ran before two wording fixes. `g4-v3-haiku-1`, `g4-v3-haiku-2` and `g6-later-haiku` ran after them.
