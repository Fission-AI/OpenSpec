# Agent notes

- When you edit YAML that people write by hand, such as `openspec/config.yaml`, use `changeSettings` from `src/utils/edit-yaml.ts`. Do not call `doc.set` and write the document back: it adds new keys at the end of the file, below the example comments, and can reformat the rest.
