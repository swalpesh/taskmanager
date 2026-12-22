'use strict';

const crypto = require('node:crypto');

// In-memory task store. Data is lost when the process restarts, which is fine
// for this project: the goal is the delivery pipeline, not persistence.
function createStore() {
  const tasks = new Map();

  return {
    list() {
      return [...tasks.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    get(id) {
      return tasks.get(id) || null;
    },
    create({ title }) {
      const task = {
        id: crypto.randomUUID(),
        title,
        done: false,
        createdAt: new Date().toISOString(),
      };
      tasks.set(task.id, task);
      return task;
    },
    update(id, changes) {
      const task = tasks.get(id);
      if (!task) return null;
      Object.assign(task, changes);
      return task;
    },
    remove(id) {
      return tasks.delete(id);
    },
    clear() {
      tasks.clear();
    },
  };
}

module.exports = { createStore };