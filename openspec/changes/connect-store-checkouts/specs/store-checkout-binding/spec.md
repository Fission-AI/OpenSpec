## ADDED Requirements

### Requirement: Resolve a selected store in the invoking checkout

OpenSpec SHALL resolve a selected store ID to the applicable checkout and report both the selected path and its provenance.

#### Scenario: Parallel checkouts use the same names

- **GIVEN** two code checkouts each declare the same store ID and connect it to separate planning checkouts containing the same change ID
- **WHEN** a user creates, implements, validates and archives a change from either code checkout
- **THEN** its planning files and canonical specs are updated in that checkout’s selected store
- **AND** its implementation guidance identifies the declaring code checkout
- **AND** the other pair and the machine registration retain their contents

#### Scenario: Portable layouts across clones and platforms

- **GIVEN** independently cloned code and planning repos with a committed relative store path
- **WHEN** a command runs from the code project or a nested directory on a supported platform
- **THEN** OpenSpec resolves the path relative to the owning project
- **AND** reports the verified checkout using native paths, including paths containing spaces

#### Scenario: Windows checkout paths

- **WHEN** a Windows project connects to a healthy store using an absolute drive path or an accessible UNC path, or a user opens the code checkout through a directory junction
- **THEN** commands use the canonical checkout, preserve its store identity and handle native separators and spaces consistently
- **AND** an inaccessible destination returns an actionable diagnostic before a write

#### Scenario: Existing selection and shared stores

- **WHEN** a project supplies only path mappings
- **THEN** selection still follows the existing explicit, nearest-root, declared and global-default rules
- **AND** an existing machine registration can satisfy IDs with no local location or required-binding policy

#### Scenario: External references and follow-up instructions

- **WHEN** the selected external planning root declares referenced stores or lifecycle actions
- **THEN** its configuration supplies those declarations and the originating code context resolves the referenced IDs
- **AND** instructions, context, discovery and doctor agree on the effective checkout
- **AND** an unavailable reference is reported with its diagnostic

### Requirement: Stop before writing to an unintended checkout

OpenSpec SHALL enforce a required local binding for its declared ID, including when the caller passes the same ID explicitly, and SHALL report how to repair an unusable connection.

#### Scenario: Unconnected, copied or broken connection

- **GIVEN** a machine registration for the same ID
- **WHEN** the required map is absent, its saved owner differs, the applicable map is unreadable or ambiguous, or its target cannot pass identity and root health checks
- **THEN** the command reports the problem and exits before writing to a planning checkout

#### Scenario: Inside a planning checkout

- **WHEN** the caller explicitly selects the ID of its healthy enclosing store
- **THEN** OpenSpec uses that checkout
- **AND** a contradictory applicable mapping produces a conflict
- **AND** a separately launched process identifies an implementation root only when its current context establishes one

### Requirement: Manage a connection for the lifetime of its checkout

The CLI SHALL let users connect an existing planning checkout, verify the result, explicitly replace it, repair a copied map and remove a local connection.

#### Scenario: Resume and replace

- **WHEN** a user binds the same canonical path again or starts a fresh agent session in the project
- **THEN** the established connection remains usable without rewriting its map or repeating setup
- **AND** replacing a valid connection requires its observed previous path and preserves concurrent edits for other IDs

#### Scenario: Recover a copied map

- **WHEN** the user identifies a new target and explicitly authorizes resetting the copied map from its recorded owner
- **THEN** OpenSpec rechecks that owner and installs only the confirmed connection in the current checkout
- **AND** the source workspace retains every connection

#### Scenario: Disconnect and dispose

- **WHEN** the user removes a connection or a clean code worktree
- **THEN** connected planning checkouts and the machine registration retain their contents
- **AND** re-creating the worktree at the same path starts without its old local connection
- **AND** a global removal attempted from a shadowed context reports how to choose the intended target
