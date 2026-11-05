// startApp with two tabs sharing one store: what a tab uploads when another tab changes the settings.

import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from '../core/app.js';
import { extractFeed } from '../core/parse.js';
import { FOR_YOU } from './fixtures/timeline.js';

// The app's repeating timers would keep the test process alive, and uploads wait out real delays.
const realTimeout = globalThis.setTimeout;
globalThis.setInterval = () => 0;
globalThis.setTimeout = (fn, _ms, ...args) => realTimeout(fn, 0, ...args);
const settle = () => new Promise(r => realTimeout(r, 30));
const POSTS = extractFeed(FOR_YOU).length;

function browser() {
  const data = new Map();
  const tabs = [];
  const created = [];
  const pushes = [];
  const request = async (method, path, body) => {
    if (method === 'POST' && path === '/api/feeds') {
      created.push(`feed${String(created.length + 1).padStart(6, '0')}`);
      return { status: 201, data: { id: created.at(-1), label: body.label } };
    }
    if (method === 'POST' && path.endsWith('/items')) {
      pushes.push({ feed: path.split('/')[3], tab: request.tab, count: body.tweets.length });
      return { status: 200, data: {} };
    }
    return { status: 200, data: {} };
  };
  const openTab = async () => {
    const watchers = [];
    const win = {
      confirm: () => true,
      fetch: async () => ({ status: 200, clone: () => ({ json: async () => FOR_YOU }) }),
      document: { cookie: 'twid=u%3D123', body: null, visibilityState: 'visible', addEventListener() {}, querySelector: () => null },
    };
    const store = {
      get: async k => structuredClone(data.get(k) ?? null),
      set: async (k, v) => {
        data.set(k, structuredClone(v));
        for (const t of tabs) if (t.watchers !== watchers) for (const w of t.watchers) w(structuredClone(v));
      },
      watch: (_k, cb) => watchers.push(cb),
    };
    const app = startApp({ win, request, store, apiOrigin: 'https://example.test' });
    const tab = { app, watchers, showHome: () => win.fetch('https://x.com/i/api/graphql/abc/HomeTimeline') };
    tabs.push(tab);
    await settle();
    return tab;
  };
  const uploaded = feed => pushes.filter(p => p.feed === feed).reduce((n, p) => n + p.count, 0);
  return { openTab, created, uploaded };
}

test('a tab uploads the posts it already has when another tab approves the account', async () => {
  const b = browser();
  const [approving, other] = [await b.openTab(), await b.openTab()];
  await other.showHome();
  await settle();
  assert.equal(b.uploaded(b.created[0]), 0);
  await approving.app.decide(true);
  await settle();
  assert.equal(b.created.length, 1);
  assert.equal(b.uploaded(b.created[0]), POSTS);
});

test('nothing is uploaded when another tab declines', async () => {
  const b = browser();
  const [deciding, other] = [await b.openTab(), await b.openTab()];
  await other.showHome();
  await settle();
  await deciding.app.decide(false);
  await settle();
  assert.equal(b.created.length, 0);
  assert.equal(other.app.view().stats.foryou.queued, 0);
});

test('posts seen while paused stay out when another tab resumes', async () => {
  const b = browser();
  const [deciding, other] = [await b.openTab(), await b.openTab()];
  await deciding.app.decide(true);
  await deciding.app.togglePauseAccount();
  await settle();
  await other.showHome();
  await settle();
  await deciding.app.togglePauseAccount();
  await settle();
  assert.equal(b.uploaded(b.created[0]), 0);
});

test('a new feed made in another tab gets the posts again after the old feed is deleted', async () => {
  const b = browser();
  const [deciding, other] = [await b.openTab(), await b.openTab()];
  await other.showHome();
  await settle();
  await deciding.app.decide(true);
  await settle();
  await deciding.app.deleteFeed();
  await settle();
  await deciding.app.decide(true);
  await settle();
  assert.equal(b.created.length, 2);
  assert.equal(b.uploaded(b.created[1]), POSTS);
});
