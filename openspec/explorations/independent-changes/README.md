# Propose changes to specs you can't write to

Exploration for [#2344](https://github.com/Fission-AI/OpenSpec/issues/2344). This page is the proposal. It is the third version.

- **[decisions.md](decisions.md)**: every product decision, the evidence for it, and what would change it.
- **[experiments.md](experiments.md)**: what was run and what happened.
- **[lab/](lab/)**: scripts that rebuild every scenario from real Git repos.
- **[v2/](v2/)** and **[v1/](v1/)**: the earlier versions, kept for the record. They are superseded.

## The idea in one sentence

Where a change is created should not limit which specs it can propose changes to.

## What you can't do today

A change lives in one `openspec/` folder, and it can only change the specs in that same folder.

That works when specs and code share a repo. It breaks when a team keeps shared specs in their own repo:

```
team-specs   (shared spec repo, owned by the platform team)
└── openspec/specs/auth/spec.md

web-app      (your code repo)
└── openspec/changes/add-sso/      your change, next to your code
```

Your `add-sso` change needs the shared auth spec to say something new. Today you have two options, and both are bad:

1. **Plan the change inside `team-specs`.** Your plan and tasks now live in a repo you may not be able to write to, away from the code and the pull request that implements them.
2. **Restate the spec in `web-app`.** When you archive, OpenSpec creates a second `auth` spec in your repo. The shared spec never changes, and now there are two.

Option 2 is what an agent did when asked to plan a real change with today's OpenSpec ([experiments.md](experiments.md#e4-propose-this-change)).

## What you'll be able to do

Keep the change in your repo. Put the update you want in the shared spec in a folder that names who owns it.

```
web-app/openspec/changes/add-sso/
├── proposal.md
├── tasks.md
├── specs/
│   └── login-page/spec.md              for web-app's own spec
└── spec-updates/
    └── team-specs/auth/spec.md         for the shared auth spec
```

The file is an ordinary delta with one extra first line:

```markdown
<!-- Proposed update to openspec/specs/auth/spec.md in team-specs, written against revision 6683cb5d0c1f4e0b9a7d2c3e4f5a6b7c8d9e0f1a -->

## ADDED Requirements

### Requirement: Enterprise SSO login
...
```

That line says three things: which repo, which file, and which revision of it the author was reading.

## The normal experience

```mermaid
sequenceDiagram
    participant Dev as You (web-app)
    participant PR as Your pull request
    participant Owner as Spec owners (team-specs)

    Dev->>Dev: "Propose this change."
    Note over Dev: The change, with spec-updates/team-specs/auth/spec.md
    Dev->>Dev: "Implement this change."
    Dev->>PR: Push code and the change together
    Dev->>Dev: Archive when the work is done
    Note over Dev: openspec list keeps showing the open update
    PR-->>Owner: Ask for review, as for any pull request
    Owner->>Owner: "Review the proposed spec updates in this PR."
    Note over Owner: Edits their spec in their repo, through their own review
    Owner-->>Dev: You pull team-specs
    Note over Dev: openspec list no longer shows it
```

**You, the developer**

1. **Ask for the change.** Your agent creates it in your repo and writes the file under `spec-updates/`. Nothing is written to `team-specs`.
2. **Implement it.** If the shared spec changed since the file was written, the implementation step says so first.
3. **Open your pull request.** It carries the code and the proposed update together.
4. **Archive when the work is done.** You don't wait for the spec's owners.
5. **Run `openspec list` any time.** It shows every proposed update the shared spec doesn't contain yet, including ones in archived changes.

**The spec's owners**

1. **Read the file in your pull request.**
2. **See what changed in their spec since you wrote it.** The first line names a revision of their repo, so one `git diff` shows it.
3. **Edit their spec in their repo.** They take all of it, part of it, or their own wording.
4. **Say where it came from** in the commit or pull request.

The owners need no OpenSpec command for this. In 5 of 5 agent sessions they used Git and an ordinary edit ([experiments.md](experiments.md#e2-review-the-proposed-updates-in-this-pr)).

## A real example

OpenSpec's own `ai-tool-paths` spec had this happen. Two pull requests changed the same requirement within a day: [#1672](https://github.com/Fission-AI/OpenSpec/pull/1672) added DeepSeek Harness and [#1738](https://github.com/Fission-AI/OpenSpec/pull/1738) added Warp.

The lab replays it across two repos. The Warp change is planned in a code repo. The spec's owners merge DeepSeek before the Warp update reaches them.

The Warp update replaces the whole requirement, and it was written before DeepSeek existed. Applied as written, it deletes the DeepSeek scenario.

**The developer's agent, asked to "Implement this change":**

> The `ai-tool-paths` spec in `core-specs` has moved from `7175627` to `5ea290a` and gained a DeepSeek Harness scenario [...] The Warp proposed update [...] was written against `7175627`, so it doesn't include that scenario. [...] merging it as-is would silently delete the `dsh` scenario.

**The owner's agent, asked to review the pull request:**

> Kept the DeepSeek Harness scenario. The PR's delta was written against `7175627`, but `main` is now at `5ea290a`, which added the `dsh` scenario. [...] I merged the Warp scenarios in around it instead.

Both quotes are from the weaker model tested.

## What OpenSpec guarantees

| Guarantee | How |
| --- | --- |
| A proposed update is never applied to your repo's specs. | It lives outside `specs/`. No released or current command reads that folder as a delta. |
| Nothing writes to a repo you only reference. | No command does. Tested with a read-only checkout. |
| Archiving your change never waits on another team. | Archive ignores `spec-updates/` and tells you what is still open. |
| An open update can't be forgotten by archiving. | `openspec list` derives it from the files on every run. |
| A proposed update is never compared against the wrong repo. | If the recorded revision isn't in the checkout, nothing is compared, and the output says why. |
| `openspec archive` won't overwrite a requirement that changed after a delta's recorded revision. | It refuses, changes no files, and says what to do. |
| Repos that keep specs beside code see no difference. | Output is identical to `main`. |

## What it leaves to you, Git and your review tool

- **Telling the owners.** OpenSpec sends nothing. You ask for review the way you already do.
- **Review, approval and merge.** The owners' pull request is the review. OpenSpec does not know whether anyone approved anything.
- **Order.** Code can merge before the spec, after it, or never. There is no lock and no required sequence.
- **Meaning.** OpenSpec compares text. Whether two requirements now contradict each other is for a person or an agent to judge. The report lists what else changed so they know to look.
- **A direct edit by the owners.** That is an ordinary Git edit, protected by ordinary Git review and merge conflicts.

## How this differs from stores and references

- **A store** answers "where does this change live?". A change in a store can change the store's specs. This proposal doesn't alter stores.
- **A reference** answers "which other specs can I read?". References are read-only context today.
- **This proposal** adds one thing: a change can now carry a proposed update to a spec it can read but not write.

A reference can also point at a folder by path, so two `openspec/` folders in one monorepo work the same way with no store.

## Is this ready?

**The direction: yes.** The model is small, it held across 9 scenario scripts and 33 agent sessions, and its failure modes are known.

**Shipping it: not yet.** Three things stand between the prototype and a release. [decisions.md](decisions.md#what-is-left) has the full list.

1. A weak model that implements a change without running any OpenSpec command gets no warning. Three of five such sessions missed the changed spec. The owners still caught it every time.
2. The hosted pull request trial used one account for both sides. Three owner sessions read a real pull request and kept everything ([experiments.md](experiments.md#e7-the-same-review-on-a-hosted-pull-request)). Review comments between people and required reviewers were not exercised.
3. The path-reference shape overlaps with [#1992](https://github.com/Fission-AI/OpenSpec/pull/1992) and should be settled there.
