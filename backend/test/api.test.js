'use strict';

const { test, beforeEach, describe } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp, validateTitle, MAX_TITLE_LENGTH } = require('../src/app');
const { createStore } = require('../src/store');

let store;
let app;

beforeEach(() => {
  store = createStore();
  app = createApp(store);
});

describe('validateTitle', () => {
  test('trims whitespace', () => {
    assert.equal(validateTitle('  buy milk  '), 'buy milk');
  });

  test('rejects empty, blank, non-string and too-long titles', () => {
    assert.equal(validateTitle(''), null);
    assert.equal(validateTitle('   '), null);
    assert.equal(validateTitle(42), null);
    assert.equal(validateTitle(undefined), null);
    assert.equal(validateTitle('x'.repeat(MAX_TITLE_LENGTH + 1)), null);
  });

  test('accepts a title at the length limit', () => {
    assert.equal(validateTitle('x'.repeat(MAX_TITLE_LENGTH)).length, MAX_TITLE_LENGTH);
  });
});

describe('GET /health', () => {
  test('returns ok', async () => {
    const res = await request(app).get('/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok' });
  });
});

describe('GET /api/info', () => {
  test('reports the environment and version from env vars', async () => {
    process.env.APP_ENV = 'test';
    process.env.APP_VERSION = 'abc1234';
    const res = await request(app).get('/api/info');
    delete process.env.APP_ENV;
    delete process.env.APP_VERSION;
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { environment: 'test', version: 'abc1234' });
  });

  test('falls back to local defaults', async () => {
    const res = await request(app).get('/api/info');
    assert.deepEqual(res.body, { environment: 'local', version: 'dev-build' });
  });
});

describe('tasks API', () => {
  test('starts with an empty list', async () => {
    const res = await request(app).get('/api/tasks');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, []);
  });

  test('creates a task that is not done yet', async () => {
    const res = await request(app).post('/api/tasks').send({ title: 'Write tests' });
    assert.equal(res.status, 201);
    assert.equal(res.body.title, 'Write tests');
    assert.equal(res.body.done, false);
    assert.ok(res.body.id);
    assert.ok(res.body.createdAt);
  });

  test('rejects a create without a valid title', async () => {
    const res = await request(app).post('/api/tasks').send({ title: '   ' });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /title is required/);
  });

  test('lists tasks in creation order', async () => {
    await request(app).post('/api/tasks').send({ title: 'first' });
    await request(app).post('/api/tasks').send({ title: 'second' });
    const res = await request(app).get('/api/tasks');
    assert.deepEqual(res.body.map((t) => t.title), ['first', 'second']);
  });

  test('marks a task as done and renames it', async () => {
    const created = (await request(app).post('/api/tasks').send({ title: 'old' })).body;

    const done = await request(app).patch(`/api/tasks/${created.id}`).send({ done: true });
    assert.equal(done.status, 200);
    assert.equal(done.body.done, true);

    const renamed = await request(app).patch(`/api/tasks/${created.id}`).send({ title: 'new' });
    assert.equal(renamed.body.title, 'new');
    assert.equal(renamed.body.done, true);
  });

  test('rejects a PATCH with no fields or a bad type', async () => {
    const created = (await request(app).post('/api/tasks').send({ title: 'x' })).body;
    const empty = await request(app).patch(`/api/tasks/${created.id}`).send({});
    assert.equal(empty.status, 400);

    const badDone = await request(app).patch(`/api/tasks/${created.id}`).send({ done: 'yes' });
    assert.equal(badDone.status, 400);
  });

  test('returns 404 when updating or deleting an unknown task', async () => {
    const patch = await request(app).patch('/api/tasks/missing').send({ done: true });
    assert.equal(patch.status, 404);
    const del = await request(app).delete('/api/tasks/missing');
    assert.equal(del.status, 404);
  });

  test('deletes a task', async () => {
    const created = (await request(app).post('/api/tasks').send({ title: 'bye' })).body;
    const del = await request(app).delete(`/api/tasks/${created.id}`);
    assert.equal(del.status, 204);
    const list = await request(app).get('/api/tasks');
    assert.deepEqual(list.body, []);
  });

  test('returns JSON for malformed request bodies', async () => {
    const res = await request(app)
      .post('/api/tasks')
      .set('Content-Type', 'application/json')
      .send('{"title": ');
    assert.equal(res.status, 400);
    assert.deepEqual(res.body, { error: 'invalid JSON body' });
  });

  test('returns JSON 404 for unknown API routes', async () => {
    const res = await request(app).get('/api/nope');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'not found' });
  });
});