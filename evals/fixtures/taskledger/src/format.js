/**
 * Format a single task as a single-line summary.
 * @param {object} task
 */
export function formatTaskLine(task) {
  const checkbox = task.status === 'done' ? '[x]' : '[ ]';
  const tags = Array.isArray(task.tags) && task.tags.length > 0
    ? ` (${task.tags.map((t) => `#${t}`).join(' ')})`
    : '';
  return `${checkbox} ${task.id} [${task.priority}] ${task.title}${tags}`;
}

/**
 * Format a list of tasks as newline-separated lines.
 * @param {Array<object>} tasks
 */
export function formatTaskList(tasks) {
  if (tasks.length === 0) return 'No tasks.';
  return tasks.map(formatTaskLine).join('\n');
}
