'use strict';

const express = require('express');
const { createStore } = require('./store');

const MAX_TITLE_LENGTH = 200;

// Returns a clean title, or null if the input is not acceptable.
function validateTitle(value) {
  if (typeof value !== 'string') return null;
  const title = value.trim();
  if (title.length === 0 || title.length > MAX_TITLE_LENGTH) return null;
  return title;
}

function createApp(store = createStore()) {
  const app = express();
  app.use(express.json({ limit: '10kb' }));

  // Liveness check used by Docker, the load balancer and Kubernetes probes.
  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Which environment and build is answering. Set by Kubernetes (APP_ENV)
  // and baked into the image at build time (APP_VERSION = git commit).
  app.get('/api/info', (req, res) => {
    res.json({
      environment: process.env.APP_ENV || 'local',
      version: process.env.APP_VERSION || 'dev-build',
    });
  });

  app.get('/api/tasks', (req, res) => {
    res.json(store.list());
  });

  app.post('/api/tasks', (req, res) => {
    const title = validateTitle(req.body && req.body.title);
    if (!title) {
      return res.status(400).json({ error: `title is required (1-${MAX_TITLE_LENGTH} characters)` });
    }
    res.status(201).json(store.create({ title }));
  });

  app.patch('/api/tasks/:id', (req, res) => {
    const body = req.body || {};
    const changes = {};

    if (body.title !== undefined) {
      const title = validateTitle(body.title);
      if (!title) {
        return res.status(400).json({ error: `title must be 1-${MAX_TITLE_LENGTH} characters` });
      }
      changes.title = title;
    }
    if (body.done !== undefined) {
      if (typeof body.done !== 'boolean') {
        return res.status(400).json({ error: 'done must be true or false' });
      }
      changes.done = body.done;
    }
    if (Object.keys(changes).length === 0) {
      return res.status(400).json({ error: 'send title and/or done' });
    }

    const task = store.update(req.params.id, changes);
    if (!task) return res.status(404).json({ error: 'task not found' });
    res.json(task);
  });

  app.delete('/api/tasks/:id', (req, res) => {
    if (!store.remove(req.params.id)) {
      return res.status(404).json({ error: 'task not found' });
    }
    res.status(204).end();
  });

  // Anything else under /api returns JSON, never an HTML error page.
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  // Last-resort error handler, e.g. malformed JSON in the request body.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(JSON.stringify({ level: 'error', msg: err.message }));
    res.status(status).json({ error: status === 400 ? 'invalid JSON body' : 'internal server error' });
  });

  return app;
}

module.exports = { createApp, validateTitle, MAX_TITLE_LENGTH };