export const CREATE_PROJECT_CHECK = `Use \`openspec instructions create --json\` (with \`--root <path>\` or \`--store <id>\` when targeting a non-local root) as the **Project check** for creation. Follow the root and error rules above. If an older CLI returns JSON without a \`root\` field, use \`openspec list --json\` for the check and continue without lifecycle actions.`;

export const CREATE_BEFORE_CHECKPOINT = `If \`lifecycleError\` is present, report its \`issues\` and \`fix\` and stop before creating any files. If \`lifecycle.before\` is present, handle those actions once following \`lifecycle.handling\`.`;

export const CREATE_COMPLETED_CHECKPOINT = `If \`openspec new change\` fails, report the error and stop. Otherwise, handle \`lifecycle.completed\` once from the earlier response, following \`lifecycle.handling\`, before writing any planning artifacts. If an action fails, keep the change and report what happened. If the user asks to retry, check what the action already did.`;
