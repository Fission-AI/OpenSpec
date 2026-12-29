# Spec Delta

## ADDED Requirements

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
