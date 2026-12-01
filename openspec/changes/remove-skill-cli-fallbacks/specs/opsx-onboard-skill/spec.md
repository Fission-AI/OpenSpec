## MODIFIED Requirements

### Requirement: Archive with Explanation

The skill SHALL archive the completed change through the archive workflow and explain what happened.

#### Scenario: Archive with narration

- **WHEN** archiving the change
- **THEN** agent explains that archiving merges the change's spec updates into the main specs and moves the change to the archive
- **AND** archives it with the archive workflow, including any question that workflow asks the user
- **AND** summarizes the outcome
- **AND** explains the long-term value (finding decisions later)

#### Scenario: Change still open

- **WHEN** the change is not archived, for any reason
- **THEN** agent explains what needs to happen next
- **AND** does not archive the change another way

### Requirement: Recap and Next Steps

The skill SHALL conclude with a recap of the steps the user actually went through and a command reference.

#### Scenario: Final recap

- **WHEN** onboarding is complete
- **THEN** agent summarizes the workflow phases the user went through
- **AND** emphasizes this rhythm works for any size change
- **AND** provides command reference table (/opsx:explore, /opsx:new, /opsx:ff, /opsx:continue, /opsx:apply, /opsx:verify, /opsx:archive)
- **AND** suggests next actions (try /opsx:new or /opsx:ff on something)

#### Scenario: Recap without archiving

- **WHEN** the change was not archived
- **THEN** the recap leaves out Archive
