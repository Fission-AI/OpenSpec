## 1. Deliver Create actions

- [x] 1.1 Extend the built-in hook list and the Create instruction read. Cover action order and modes, omitted fields, Store selection, custom schemas and concurrent scaffold attempts.

## 2. Handle the operation in built-in workflows

- [x] 2.1 Cover New, Propose, Fast-forward, confirmed Explore capture and Onboard on the skill and command surfaces. Verify action order, scope and resume behavior.
- [x] 2.2 Audit Apply and Archive across workflows. Route real implementation in Onboard through Apply, and align single and bulk Archive on cancellation and preflight failure.
- [x] 2.3 Document the operation boundaries in the router's setup reference and changeset, regenerate distributed skills and parity hashes, and [prepare the guide and tracker example for #2308](https://github.com/Fission-AI/OpenSpec/pull/2333#issuecomment-7301232785).

## 3. Verify

- [x] 3.1 Run strict change validation, build, typecheck, lint and the test suite. Exercise the tracker configuration against the built CLI.
