# opsx-apply-skill Specification

## Purpose
Defines how the apply skill reads the current apply inputs for a change while keeping the existing apply workflow behavior.

## Requirements

### Requirement: Consume current apply operation inputs

The `/opsx:apply` skill SHALL consume current project context and apply operation guidance returned by `openspec instructions apply --change "<name>" --json` while preserving its existing state-driven workflow.

#### Scenario: Apply context and guidance are configured

- **WHEN** apply instruction output contains `context` and `operationGuidance`
- **THEN** the skill treats context as a required prompt-level instruction input
- **AND** tells the agent to read it and apply relevant project facts, conventions, and constraints
- **AND** treats operation guidance as optional additive advice
- **AND** tells the agent to read and consider it and follow entries that are applicable and compatible with the built-in workflow

#### Scenario: Apply operation inputs are absent

- **WHEN** apply instruction output omits context and operation guidance
- **THEN** the skill continues with its existing apply workflow

#### Scenario: Runtime instructions conflict with apply state

- **WHEN** context or operation guidance conflicts with CLI-returned state, missing artifacts, tasks, progress, context files, or built-in instruction
- **THEN** the generated skill keeps required project context and advisory operation guidance separate from the CLI-returned apply fields
- **AND** tells the agent to report context conflicts
- **AND** tells the agent to explain why conflicting or inapplicable operation guidance was not followed
- **AND** this change does not modify the CLI-returned state, missing artifacts, tasks, progress, context files, or built-in instruction
- **AND** the template tells the agent that neither field is evidence of task completion or permission to bypass a blocked state
- **AND** the system does not represent that prompt-level precedence as an enforceable check

#### Scenario: Apply consumes runtime instructions without copying them

- **WHEN** the skill receives context or operation guidance
- **THEN** it does not copy those fields verbatim into implementation files or planning artifacts unless separately requested by the user

### Requirement: Preserve apply workflow behavior

The `/opsx:apply` skill template and CLI contract SHALL keep their existing change selection, context loading, task progression, pause-on-blocker behavior, and completion reporting structure in this change.

#### Scenario: Runtime inputs are consumed

- **WHEN** apply instructions return configured operation inputs
- **THEN** no CLI-controlled apply state transition, required implementation task, or completion criterion is added, removed, or replaced solely by this change

### Requirement: Handle Apply lifecycle checkpoints

The `/opsx:apply` skill and command SHALL take lifecycle actions only from the optional `lifecycle` and `lifecycleError` fields of the initial `openspec instructions apply --change "<name>" --json` read, and SHALL handle each action following `lifecycle.handling`. It SHALL NOT make extra CLI calls, including `openspec lifecycle actions`, to find them.

#### Scenario: No lifecycle fields

- **WHEN** the apply read has no `lifecycle` or `lifecycleError` field, because no trigger matches or the CLI predates lifecycle actions
- **THEN** the skill runs its existing workflow with no extra CLI calls

#### Scenario: Ready to implement with before actions

- **WHEN** the change is ready to implement and the apply read includes `lifecycle.before`
- **THEN** the skill reads every `contextFiles` path first
- **AND** handles `lifecycle.before` once per start or resume, before any edits, in the listed order

#### Scenario: Ready to implement with a lifecycle error

- **WHEN** the change is ready to implement and the apply read includes `lifecycleError`
- **THEN** the skill reports the error's issues and fix
- **AND** stops before editing any files

#### Scenario: Change is blocked

- **WHEN** the apply read returns `state: "blocked"`
- **THEN** the skill handles neither `lifecycle.before` nor `lifecycle.completed`

#### Scenario: Change is already complete

- **WHEN** the initial apply read returns `state: "all_done"`
- **THEN** the skill skips `lifecycle.before`
- **AND** when `lifecycle.completed` is present, reads every `contextFiles` path before handling it
- **AND** when `lifecycleError` is present, reports it and finishes normally

#### Scenario: Task loop refreshes

- **WHEN** the skill reruns the apply read during the task loop
- **THEN** it ignores `lifecycle` and `lifecycleError` in that response
- **AND** repeats no `before` offer and handles no `completed` action mid-loop

#### Scenario: Implementation finishes

- **WHEN** Apply finishes implementing during the session (all tracked tasks reach `state: "all_done"`, or freeform implementation finishes without pausing on a schema without task tracking)
- **THEN** the skill handles `lifecycle.completed` from the initial read once
- **AND** when `lifecycleError` was present, reports it and finishes normally

#### Scenario: Apply pauses

- **WHEN** the skill pauses on a blocker, question, or interruption before implementation finishes
- **THEN** it does not handle `lifecycle.completed`

### Requirement: Apply ticks each task in its task file

The Apply skill SHALL have the agent mark each finished task in the task file that holds it, as soon as that task is done and before the next one starts. The skill SHALL take the task files from the apply instructions and SHALL NOT depend on the reply's parsed `tasks` list or its line numbers.

#### Scenario: A task is finished

- **WHEN** the agent finishes a task during Apply
- **THEN** it changes that task's checkbox from `- [ ]` to `- [x]` in the task file before starting the next task
- **AND** it leaves every other checkbox as it was

#### Scenario: A run is interrupted

- **WHEN** an Apply run stops after some tasks are finished and before others are started
- **THEN** the task files already show the finished tasks as ticked

#### Scenario: Several task files

- **WHEN** the change's tasks are spread over more than one task file
- **THEN** the agent ticks each task in the file that holds it
- **AND** a task with the same text in another file stays unticked until that task is done too

### Requirement: Apply rereads progress once, before reporting completion

When the work finishes or pauses, the Apply skill SHALL have the agent run `openspec instructions apply` once more and report progress and completion from that reply's `progress` and `state`. The skill SHALL NOT require a reread after each task; whether to refresh at any other moment is the agent's decision.

#### Scenario: Every task is done

- **WHEN** the agent has ticked every task it was given
- **THEN** it asks the CLI for the apply instructions once more
- **AND** it reports the change as complete only when that reply has `state: "all_done"`

#### Scenario: The CLI still counts work left

- **WHEN** the agent believes every task is done
- **AND** the final reply reports tasks remaining, for example because a task was added during the run or a checkbox has no description
- **THEN** the agent does not report the change as complete
- **AND** it handles no completion lifecycle action
- **AND** it either finishes the remaining work or tells the user what the CLI still counts as open

#### Scenario: Work pauses

- **WHEN** Apply pauses before every task is done
- **THEN** the agent asks the CLI once and reports the completed and total counts from that reply

#### Scenario: No reread between tasks is required

- **WHEN** the agent finishes a task and other tasks are still pending
- **THEN** the skill asks for no CLI call before the next task starts

#### Scenario: Schema without task tracking

- **WHEN** the schema configures no task tracking
- **THEN** completion follows the existing rule for such schemas, and no progress count gates it
