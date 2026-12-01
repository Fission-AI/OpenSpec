## MODIFIED Requirements

### Requirement: Archive with Explanation

The skill SHALL use the archive workflow when archiving a change and report the outcome.

#### Scenario: Archive with narration

- **WHEN** archiving the change
- **THEN** agent explains that the archive workflow offers to merge the change's spec updates into the main specs and moves the change to the archive
- **AND** archives it with the archive workflow, including any question that workflow asks the user
- **AND** summarizes the outcome
- **AND** explains the long-term value (finding decisions later)

#### Scenario: Change still open

- **WHEN** the change is not archived, for any reason
- **THEN** agent explains what needs to happen next
- **AND** does not archive the change another way

### Requirement: Recap and Next Steps

The skill SHALL conclude with a recap of the completed steps and a reference to the available workflows.

#### Scenario: Final recap

- **WHEN** onboarding is complete
- **THEN** agent summarizes the completed workflow phases
- **AND** emphasizes this rhythm works for any size change
- **AND** provides a brief reference to the workflows available in the current session
- **AND** suggests a relevant next step

#### Scenario: Recap without archiving

- **WHEN** the change was not archived
- **THEN** the recap leaves out Archive
