# Evidence for the checkout proposal

## Run the comparison

From a checkout of this PR with its dependencies installed, run the command below. It builds unmodified OpenSpec 2.3.0 and a disposable prototype from `7413e414`, then runs both against real repositories. It creates private Git repositories, XDG directories and temporary worktrees. Dependencies are reused from the PR checkout. The experiment requires Node compatible with the project, Git and Python 3.9+.

```sh
python3 openspec/changes/connect-store-checkouts/experiments/replay.py
```

The baseline and prototype run the real CLI as separate processes. Two workflows use the same store ID, change ID, capability ID and reference ID. They write different labels so a valid-looking result from the wrong checkout fails an assertion. The replay supplies the human-authored artifacts and the implementation edit. It takes the edit locations from the CLI, runs strict validation and uses the normal archive command to merge each delta. A separate live-agent trial performed actual implementation and spec edits.

## What prompted the change

A user working inside a planning worktree reported that adding the agent’s suggested `--store` flag redirected writes to another checkout. A second report described the cost of registering a store after each clone and the inability to address two copies by ID. Another user explicitly wanted a single view across worktrees. That is a good reason to retain intentional sharing. The frequency of either preference across all users is unknown. [#1714](https://github.com/Fission-AI/OpenSpec/issues/1714) · [#1950](https://github.com/Fission-AI/OpenSpec/issues/1950) · [#2254](https://github.com/Fission-AI/OpenSpec/issues/2254)

An earlier proposal and implementation added project registries. Their review found the original invocation context getting lost on explicit selection, on declared pointers and on automatic selection. We borrowed the external-store regression case. We dropped selection by the first entry and merging ancestor registries. An earlier implementation-root report is why the replay asserts both code and planning destinations. [Proposal #1956](https://github.com/Fission-AI/OpenSpec/pull/1956) · [Implementation #2080](https://github.com/Fission-AI/OpenSpec/pull/2080#issuecomment-6504933565) · [Implementation root #2013](https://github.com/Fission-AI/OpenSpec/issues/2013)

## What the experiments established

The runs below used macOS, Git 2.49.0 and Node 23.10.0. “Global” means a machine registration inside the temporary fixture.

| Experiment | Observation | Consequence |
| --- | --- | --- |
| Two code worktrees on 2.3.0 | A created `same-change` in the global checkout. B saw it and could not create its own. Inside planning A, unscoped list showed A but `--store plans` showed global. Registering B returned `store_id_conflict`. | Correct both code-origin lookup and explicit selection from within a store. |
| Two complete workflows on the prototype | A and B each received their own artifact paths, implementation root, reference summary and lifecycle action. Both strictly validated and archived. Each canonical spec contained its own label. File hashes for both global checkout trees and registry bytes matched the baseline afterward. | Verify destinations and contents after Archive. A successful exit alone proves little. |
| Ten code and planning worktrees | Ten concurrent workers created and reopened the same change ID. Each read its own task marker from a fresh process. | A connection can outlive the agent session. Ten-way setup and resumption were exercised separately from the two full archive workflows. |
| Independent clones and a shared sibling | A committed relative map worked in two independent pairs with an empty registry. Two sibling code folders pointing at the same `../planning` both resolved to that one folder. | Promise correct routing to the configured path. Only distinct physical targets give independent changes. |
| References, changed cwd and a bad registry | The planning repo’s config declared `contract`. Its own map pointed at B. Starting in code A still resolved A’s contract. Starting a fresh process in planning A used that planning checkout’s own context. Breaking the global registry left valid local references reachable. | Preserve the originating snapshot throughout one invocation. A fresh process cannot infer a previous code project. |
| Broken targets and OS permissions | Missing paths, duplicate YAML keys, copied owners, conflicting enclosing stores, wrong IDs and unhealthy roots stopped writes. A missing reference produced a warning. A read-only changes directory denied creation without redirecting the write. | Distinguish unavailable references, unresolved roots and filesystem permissions in diagnostics. |
| Inventory and cleanup | Human list and doctor showed the missing binding and the exact bind command, both alone and beside a healthy store. Cleanup named both paths when a local checkout shadowed a registration. A matching path allowed unregister and retained the existing confirmation for removal. | A user can diagnose routing from ordinary CLI output and deliberately manage the registered checkout. |
| Existing CLI and agent contracts | Seven existing suites ran against the patched CLI. Two assertions initially failed. Restoring the original JSON rows in global-only inventories and retaining the existing declaration error prefixes in generated guidance brought all 189 tests back to green. | Limit provenance fields to inventories using checkout bindings. Keep older declaration errors recognizable to updated skills. |
| Contended setup | Two simultaneous first binds for different IDs survived. Of two replacements naming the same old path, one won and the stale one failed. Repeating a bind preserved the map timestamp. Unbinding retained the target. | Lock the entire read-modify-write and check the observed destination under lock. |
| Older CLI | With the required object form, 2.3.0 returned `invalid_store_pointer` on plain list. The same binary accepted `new change old-explicit --store plans` and wrote globally. | Pin all writers before rollout. A declaration alone cannot protect a team with mixed binaries. |

### Where the map should live

| Alternative tested or investigated | Why we chose the checkout-local map |
| --- | --- |
| Put paths in tracked `openspec/config.yaml` | Editing an inline path dirtied the tracked selection file in our fixture. The old CLI ignored the new field and selected global. Git cannot ignore one YAML field. The typed required declaration belongs here because it is team policy. |
| Untracked map beside the code | Plain `git worktree remove` refused to remove the worktree. The baseline fixture reproduced exit 128. |
| Map plus repository-local Git exclude | Ordinary removal succeeded. Git returned the same `info/exclude` path in both worktrees. Native setup would need write access to common repository metadata. |
| Private Git worktree metadata | An arbitrary file in the private Git directory survived fresh processes and disappeared on worktree removal. Native `git config --worktree` on our linked checkouts refused until a repository-wide extension was enabled. Private Git storage also needs a second design for plain project directories. [Git worktree configuration](https://git-scm.com/docs/git-worktree#_configuration_file) |
| Map in a directory that ignores its own generated files | Ordinary Git status stayed clean and worktree removal succeeded. The next checkout created at that code path had no binding. The same reader worked in an independent clone and a non-Git project. |
| Choose by branch name, environment variable or ancestor workspace | Detached worktrees have no branch to pair. In the nested fixture an unrelated child could otherwise inherit its parent’s map. An environment variable would also have to survive agent restarts. Codex documents detached worktrees. Terraform documents wrong-target risk from an interactive workspace override. [Codex worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees) · [Terraform workspace selection](https://developer.hashicorp.com/terraform/cli/config/environment-variables#tf_workspace) |

### What happened with actual agents

Five fresh Codex Work Mode sessions exercised setup, resumption and repair. The user prompts supplied an intended checkout only when a developer would know it. The environment supplied the normal project skills and a PATH entry for the prototype CLI. Invocation counts below come from the sessions’ command records. These are individual observations, with no statistical claim about latency or model performance.

| Session | Result |
| --- | --- |
| Setup and propose, original workflow guidance plus a setup reference | “Use the planning checkout at ../planning violet for this feature, and propose a change called trim-label so displayLabel trims surrounding whitespace.” One bind, no setup questions, 24 OpenSpec calls. Fourteen carried `--store`. The proposal, spec and tasks landed only in planning violet. |
| Fresh session in the same code checkout | “Implement trim-label, run the tests, then sync the specs and archive the change.” No rebind or store question. Two of six tests failed before the edit, all six passed afterward. Code and tests landed in code violet, the canonical spec and archived artifacts in planning violet. The agent used the skill’s filesystem move for archiving. The independent replay above tests the actual archive CLI. |
| Same setup and proposal with revised generated guidance and CLI hints | In amber, one bind, no setup questions, 19 OpenSpec calls and zero `--store` flags. Strict validation passed. Two calls were avoidable because the agent checked the CLI help and attempted create instructions before binding. |
| Unspecified target after a copied binding | The agent stopped before creating `uppercase-label` and asked which planning checkout to use. Once given planning green, it repaired the connection and completed the proposal. Its manual backup, `stores.yaml.copied`, appeared in Git status. |
| Native repair after explicit authorization | From a second worktree containing a copied map, the agent used `store bind <orange> --reset-copied-from <old-code-checkout> --json`. It verified orange with unscoped list. No additional question or backup file was needed. Git status for the binding directory was clean. |

To repeat the agent comparison, create a new fixture directory. Put its printed `bin` directory first on the agent’s PATH. Start in `code violet` or `code amber`, use the first prompt from the table with the corresponding color, then open a **fresh session** for the implementation prompt. Compare Git status in both code and planning directories, the actual spec and the global checkout. The wrapper isolates OpenSpec data and config for each lab.

```sh
python3 openspec/changes/connect-store-checkouts/experiments/replay.py --agent-lab /tmp/openspec-agent-review
```

### Worktree launchers and remaining evidence

Claude Code 2.1.333 created a genuine nested worktree with `claude --worktree`. It started without the local binding. After binding it, a new CLI process resolved the intended target. With `openspec/checkout/stores.yaml` in the parent’s `.worktreeinclude`, Claude copied the ignored map into another worktree. The prototype rejected its owner. Ordinary Git removal of the first Claude worktree also reported a Claude session lock. The binding creates no such lock. Leave harness-owned cleanup to the harness. Conductor and VS Code document ways to transfer ignored files into a workspace. [Claude Code worktrees](https://code.claude.com/docs/en/worktrees) · [Conductor file copying](https://www.conductor.build/docs/reference/worktreeinclude) · [VS Code worktrees](https://code.visualstudio.com/docs/agents/run/worktrees)

Claude inference required a login. The standalone Codex CLI could not start its local app server in the execution sandbox. The above agent observations are from Work Mode. Conductor had no authenticated CLI session. Native Windows filesystem behavior, a live Claude workflow, a novice developer walkthrough and hosted-agent permissions remain release checks. The complete local repository test run also encountered sandbox-denied loopback listeners in three unrelated suites.

**Prototype coverage.** The spike connects real root resolution, list, doctor, context, references and workflow hints to the candidate map. The full replay also passed with inherited Git paths pointing outside the fixture and left those locations untouched. Generated skills are available from the agent-lab fixture. Production still needs complete schema normalization, CLI completion and help contracts, structured errors for every management operation, parity checks across installed skills, and inventory coverage when the whole map is unreadable. See the [delivery checklist](tasks.md).

**What would change the recommendation.** If native Windows path aliases or worktree cleanup defeat a recorded owner, revise the owner comparison before standardizing the map. If teams regularly need one portable and one private location for the same ID, revisit overriding a tracked map. If observed owners cannot diagnose an unconnected worktree with the returned fix, improve that diagnostic before adding configuration. No user interviews or adoption-rate estimate underpin this proposal.
