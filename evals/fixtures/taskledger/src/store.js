const VALID_STATUSES = new Set(['open', 'done']);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);

/**
 * Normalize an array of tag strings into unique, trimmed, lowercase tags.
 * @param {string[] | undefined} tags
 * @returns {string[]}
 */
export function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw.trim().toLowerCase();
    if (cleaned.length > 0 && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

export class TaskStore {
  /**
   * @param {Array<object>} [initialTasks]
   */
  constructor(initialTasks = []) {
    /** @type {Map<string, object>} */
    this.tasks = new Map();
    this.nextId = 1;
    for (const task of initialTasks) {
      this.add(task);
    }
  }

  /**
   * Add a new task to the store.
   * @param {{ id?: string, title: string, status?: string, priority?: string, tags?: string[], dueDate?: string | null, estimateHours?: number | null }} input
   */
  add(input) {
    if (!input || typeof input.title !== 'string' || input.title.trim().length === 0) {
      throw new Error('Task title is required');
    }

    const status = input.status ?? 'open';
    if (!VALID_STATUSES.has(status)) {
      throw new Error(`Invalid status: ${status}`);
    }

    const priority = input.priority ?? 'medium';
    if (!VALID_PRIORITIES.has(priority)) {
      throw new Error(`Invalid priority: ${priority}`);
    }

    let id = input.id;
    if (id !== undefined) {
      if (this.tasks.has(id)) {
        throw new Error(`Duplicate task id: ${id}`);
      }
    } else {
      do {
        id = `T-${String(this.nextId++).padStart(3, '0')}`;
      } while (this.tasks.has(id));
    }

    const record = {
      id,
      title: input.title.trim(),
      status,
      priority,
      tags: normalizeTags(input.tags),
      dueDate: input.dueDate ?? null,
      estimateHours: typeof input.estimateHours === 'number' ? input.estimateHours : null,
    };

    this.tasks.set(id, record);
    return { ...record, tags: [...record.tags] };
  }

  /**
   * Retrieve a task by id.
   * @param {string} id
   */
  get(id) {
    const task = this.tasks.get(id);
    return task ? { ...task, tags: [...task.tags] } : null;
  }

  /**
   * Mark a task as completed.
   * @param {string} id
   */
  complete(id) {
    const task = this.tasks.get(id);
    if (!task) {
      throw new Error(`Task not found: ${id}`);
    }
    task.status = 'done';
    return { ...task, tags: [...task.tags] };
  }

  /**
   * Return all tasks in insertion order.
   */
  list() {
    return Array.from(this.tasks.values(), (task) => ({ ...task, tags: [...task.tags] }));
  }

  /**
   * Serialize tasks to JSON string.
   */
  toJSON() {
    return JSON.stringify(this.list(), null, 2);
  }
}
