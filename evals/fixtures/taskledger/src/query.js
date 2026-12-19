/**
 * Filter tasks by status ('open' | 'done').
 * @param {Array<object>} tasks
 * @param {string} status
 */
export function filterByStatus(tasks, status) {
  return tasks.filter((task) => task.status === status);
}

/**
 * Filter tasks by priority ('low' | 'medium' | 'high').
 * @param {Array<object>} tasks
 * @param {string} priority
 */
export function filterByPriority(tasks, priority) {
  return tasks.filter((task) => task.priority === priority);
}

/**
 * Search tasks whose title contains the case-insensitive substring.
 * @param {Array<object>} tasks
 * @param {string} text
 */
export function searchByTitle(tasks, text) {
  const needle = String(text ?? '').trim().toLowerCase();
  if (!needle) return [...tasks];
  return tasks.filter((task) => task.title.toLowerCase().includes(needle));
}
