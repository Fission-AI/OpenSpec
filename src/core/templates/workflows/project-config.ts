export const PROJECT_CONFIG_REFERENCE = `# Write project guidance in \`openspec/config.yaml\`

Save guidance only when the user explicitly asks for a lasting project rule. A clear request needs no further approval.

If \`root.store_id\` is set, guidance applies to the whole store. Ask before writing unless the request covers that scope.

Include only constraints that change how agents write artifacts or carry out a workflow. Leave out project documentation and facts agents can read from the code, such as the tech stack.

- Put shared constraints in \`context\`. Every artifact gets them, as do create, apply, and archive.
- Put instructions for one artifact under \`rules\`, keyed by the artifact ID.
- For how to apply or archive a change, use \`operations.apply.guidance\` or \`operations.archive.guidance\`.

\`\`\`yaml
schema: spec-driven
context: |
  Write all artifacts in Spanish.
rules:
  proposal:
    - State what is out of scope.
\`\`\`

Check \`<root.path>/openspec/config.yaml\`, then \`config.yml\`. Read the first file you find and preserve unrelated settings. If neither exists, use \`config.yaml\`.
`;
