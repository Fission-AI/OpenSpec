---
"@fission-ai/openspec": patch
---

The standalone installer (`install.sh`) no longer takes a missing file for a finished download. On a `curl` that exits 0 for a 404 when `--retry` is set (8.14.1 on macOS 27.3), installing while the newest release was still being prepared failed with an `awk` error. It now falls back to the newest complete release, as intended.
