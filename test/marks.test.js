import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHTML } from 'linkedom';
import { createApi } from '../core/api.js';
import { renderDirectory, renderFeed, renderSearch } from '../core/browse.js';
import { createPrivilegedRequest } from '../core/host.js';
import { renderTweet, setVerified } from '../core/render.js';
import { createNameMarker } from '../core/xmarks.js';

const tick = () => new Promise(r => setTimeout(r, 5));
const DAY = 864e5;
const fakeWin = { setTimeout: () => 0, MutationObserver: class { observe() {} disconnect() {} } };
const marks = (root, h) => [...root.querySelectorAll(`[data-xfs-check="${h}"]`)];

// X's current markup for a post header (react-native-web, data-testid): the blue check sits inside the
// name link and the company logo beside it; the @handle is in the next column.
const OLD_HEADER = `<article><div data-testid="User-Name"><div class="name">
  <div><a href="/Connectinator"><div><div dir="ltr"><span>Connect Inator</span></div>
    <div dir="ltr"><svg data-testid="icon-verified"></svg></div></div></a></div>
  <div class="aff"><a href="/xai"><img alt="xAI"></a></div></div>
  <div><a href="/Connectinator"><span>@Connectinator</span></a><span>·</span><a href="/Connectinator/status/1"><time>2h</time></a></div>
</div><div><a href="/Connectinator"><img alt=""></a></div><div>hello <a href="/Connectinator">@Connectinator</a></div></article>`;
// The newer markup X serves to signed-out visitors (no data-testid).
const NEW_HEADER = `<div class="flex flex-col"><span class="row"><a href="/connectinator"><div dir="auto">Connect Inator</div></a>
  <div><span aria-label="Verified account"><svg></svg></span><a aria-label="X" href="/X"><img alt="X"></a></div></span>
  <span><a href="/connectinator"><span>@connectinator</span></a></span></div>`;
const PROFILE = `<div data-testid="UserName"><div><div><div><div><span><span>Connect Inator</span></span>
  <span><svg data-testid="icon-verified"></svg></span></div></div><div><span>@connectinator</span></div></div></div></div>`;
const REPOST = `<article><div><a href="/connectinator"><span>Connect Inator reposted</span></a></div>
  <div data-testid="User-Name"><div><a href="/bob"><span>Bob</span></a></div><div><a href="/bob"><span>@bob</span></a></div></div></article>`;

test('marks names on x.com after X\'s own badges and before the @handle, once', () => {
  const { document } = parseHTML(`<!doctype html><html><body>${OLD_HEADER}${NEW_HEADER}${PROFILE}${REPOST}</body></html>`);
  const marker = createNameMarker(document, fakeWin);
  marker.set(['connectinator']);
  marker.scan();
  marker.scan();
  const all = marks(document, 'connectinator');
  assert.equal(all.length, 3, document.body.innerHTML);
  // Post header: last in the name block, after the company logo; the @handle, avatar and mention get none.
  const nameBlock = document.querySelector('.name');
  assert.equal(nameBlock.lastElementChild, all[0]);
  assert.equal(all[0].previousElementSibling.className, 'aff');
  // Signed-out markup: after the badge group, inside the name row.
  const row = document.querySelector('.row');
  assert.equal(row.lastElementChild, all[1]);
  // Profile header: in the name row, not beside the @handle.
  assert.ok(all[2].parentElement.textContent.includes('Connect Inator'));
  assert.ok(!all[2].parentElement.textContent.includes('@connectinator'));
  // A "reposted" line has no @handle nearby, so it isn't a name header.
  assert.equal(document.querySelectorAll('article')[1].querySelectorAll('[data-xfs-check]').length, 0);
  assert.equal(all[0].getAttribute('title'), '@Connectinator publishes a verified feed on feeds');

  marker.set([]);
  marker.scan();
  assert.equal(document.querySelectorAll('[data-xfs-check]').length, 0);
});

test('gold check on verified authors in cards, also for cards drawn before the list arrived', () => {
  const { document } = parseHTML('<!doctype html><html><body><main></main></body></html>');
  const main = document.querySelector('main');
  const rec = handle => ({ id: '1', created_at: null, text: 'hi', lang: null, reply_to: null, urls: [], media: [],
    author: { id: '9', handle, name: handle, avatar: null }, quoted: null, retweeted: null });
  setVerified([]);
  main.append(renderTweet(document, rec('Alice')), renderTweet(document, rec('bob')));
  assert.equal(main.querySelectorAll('.xfs-gold').length, 0);
  setVerified(['alice'], main);
  assert.equal(main.querySelectorAll('.xfs-gold').length, 1);
  assert.equal(main.querySelector('.xfs-name').nextElementSibling.className, 'xfs-gold');
  assert.equal(renderTweet(document, rec('ALICE')).querySelectorAll('.xfs-gold').length, 1);
  setVerified([], main);
  assert.equal(main.querySelectorAll('.xfs-gold').length, 0);
});

test('verified feeds show the gold check; the demo feed explains ages past 14 days', async () => {
  const { document } = parseHTML('<!doctype html><html><body><div id="m"></div></body></html>');
  const m = document.getElementById('m');
  const old = Date.now() - 20 * DAY;
  const feeds = [
    { id: 'lnu1lpon6j', label: '@connectinator', last_push_at: old, following_at: old, verified_handle: 'Connectinator', demo: true },
    { id: 'feedbbbbbb', label: 'my picks', last_push_at: Date.now() - 2 * DAY, foryou_at: 1, verified_handle: 'bob', demo: false },
    { id: 'feedcccccc', label: 'demo but new', last_push_at: Date.now() - 2 * DAY, foryou_at: 1, demo: true },
  ];
  await renderDirectory(document, m, { listFeeds: async () => ({ feeds, next: null }) }, {});
  const rows = [...m.querySelectorAll('.xfs-feed')];
  assert.equal(rows[0].querySelectorAll('.xfs-gold').length, 1);
  assert.equal(rows[0].querySelector('.xfs-badge').textContent, ''); // the name already is the @handle
  assert.equal(rows[1].querySelector('.xfs-badge').textContent, '@bob');
  assert.match(rows[0].textContent, /active 20 days ago \(this feed is kept beyond 14 days for demo purposes\)/);
  assert.ok(!rows[1].textContent.includes('demo purposes'));
  assert.ok(!rows[2].textContent.includes('demo purposes'));

  const item = { session: old, tweet: { id: '1', created_at: null, text: 'hi', urls: [], media: [],
    author: { id: '9', handle: 'alice', name: 'Alice', avatar: null } } };
  await renderFeed(document, m, { getFeed: async () => ({ feed: feeds[0], kind: 'following', items: [item], next: null }) },
    'lnu1lpon6j', { back: () => {} });
  assert.match(m.textContent, /check it\. This feed is kept beyond 14 days for demo purposes\./);
  assert.ok(!m.textContent.includes('Entries expire after 14 days.'));
  const back = m.querySelector('.xfs-back');
  assert.equal(back.textContent, 'All feeds');
  assert.equal(back.firstChild.tagName.toLowerCase(), 'svg');
  assert.equal(m.querySelector('a.xfs-badge').getAttribute('href'), 'https://x.com/Connectinator');

  const search = async () => ({ results: [{ tweet: item.tweet, seen: [
    { feed_id: 'lnu1lpon6j', kind: 'following', label: '@connectinator', session: old, verified: 'connectinator', demo: true }] }], next: null });
  await renderSearch(document, m, { search, listFeeds: async () => ({ feeds: [] }) }, 'hi', {});
  await tick();
  const seen = m.querySelector('.xfs-seen');
  assert.equal(seen.querySelector('.xfs-chip').textContent, '@connectinator · Following · 20 days ago');
  assert.equal(seen.querySelectorAll('.xfs-chip .xfs-gold').length, 1);
  assert.equal(seen.lastElementChild.textContent, '(this feed is kept beyond 14 days for demo purposes)');
});

test('the verified list passes the host allowlist', async () => {
  const paths = [];
  const api = createApi(createPrivilegedRequest(async (method, path) => { paths.push(path); return { status: 200, data: { handles: [] } }; },
    { get: async () => null, set: async () => {} }));
  assert.deepEqual(await api.verified(), { handles: [] });
  assert.deepEqual(paths, ['/api/verified']);
});
