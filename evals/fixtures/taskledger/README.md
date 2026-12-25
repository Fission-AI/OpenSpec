# TaskLedger

A lightweight, zero-dependency in-memory and JSON-backed task ledger.

## Structure

- `src/store.js` — `TaskStore` class for creating, updating, completing, and loading tasks.
- `src/query.js` — pure query/filter helpers over task arrays.
- `src/format.js` — human-readable formatting helpers for tasks and lists.
- `src/index.js` — public module exports.

## Testing

```bash
npm test
```
