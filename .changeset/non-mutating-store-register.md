---
"@fission-ai/openspec": minor
---

Make `openspec store register` non-mutating and `.openspec-store/store.yaml` optional for registered roots:

- `openspec store register <path>` now records a machine-local alias in `registry.yaml` without writing `.openspec-store/store.yaml` into the target repository or requiring `--yes` confirmation, enabling registration of ordinary repo-local projects and read-only checkouts.
- Clarify two-tier identity guarantees: when `.openspec-store/store.yaml` is present (e.g., created by `openspec store setup`), committed identity is strictly enforced (`store_identity_mismatch` / `invalid_store_metadata` fail closed) and `openspec store remove` is allowed; when absent, resolution validates root health and rejects config-only pointer repos while `openspec store remove` continues to refuse destructive deletion (directing users to `openspec store unregister`).
- Surface local-alias identity cleanly in `openspec store doctor` and `openspec doctor`, including `store_registered_remote_divergence` when a registered checkout's `origin` changes after registration.
