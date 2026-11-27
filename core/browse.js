// Directory, feed and search views, shared by the on-x.com panel and the public web page.
// `nav` = { home(), openFeed(id, kind?), search(q, feedId?, feedLabel?) } lets each host route its own way.

import { ago, backButton, el, goldCheck, isolateKeys, renderTweet, sessionLabel } from './render.js';
import { isHandle } from './safe.js';

const KIND_TABS = [['foryou', 'For You'], ['following', 'Following']];
const KIND_NAME = Object.fromEntries(KIND_TABS);
const RETENTION_MS = 14 * 864e5;
const DEMO_NOTE = '(this feed is kept beyond 14 days for demo purposes)';

// A demo feed's posts outlive the 14-day expiry, so ages older than that say why.
const pastExpiry = (ms, demo) => !!(demo && ms && Date.now() - ms > RETENTION_MS);
const age = (ms, demo) => (pastExpiry(ms, demo) ? `${ago(ms)} ${DEMO_NOTE}` : ago(ms));

function errorText(e) {
  if (e.status === 400) return 'Type at least one word to search for.';
  if (e.status === 429) return 'Too many requests. Wait a minute and try again.';
  return e.message;
}

function searchForm(doc, placeholder, value, onSubmit) {
  const form = el(doc, 'form', 'xfs-search');
  const input = el(doc, 'input');
  input.type = 'search';
  input.placeholder = placeholder;
  input.value = value || '';
  input.maxLength = 200;
  input.setAttribute('aria-label', placeholder);
  isolateKeys(input);
  const button = el(doc, 'button', 'xfs-btn', 'Search');
  button.type = 'submit';
  form.append(input, button);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const q = input.value.trim();
    if (q) onSubmit(q);
  });
  return form;
}

const searchBox = (doc, ...parts) => { const b = el(doc, 'div', 'xfs-searchbox'); b.append(...parts); return b; };

const moreButton = doc => el(doc, 'button', 'xfs-btn xfs-more', 'Load more');

// The gold check (and "@handle" when the feed's name is something else) for feeds whose publisher proved
// control of that X account. A link to the account where allowed.
function badge(doc, handle, asLink, label) {
  if (!isHandle(handle)) return null;
  const title = `Published by @${handle} (account verified)`;
  const b = el(doc, asLink ? 'a' : 'span', 'xfs-badge');
  b.append(goldCheck(doc, title));
  if (label?.toLowerCase() !== `@${handle}`.toLowerCase()) b.append(doc.createTextNode(`@${handle}`));
  b.title = title;
  if (asLink) { b.href = `https://x.com/${handle}`; b.target = '_blank'; b.rel = 'noopener noreferrer'; }
  return b;
}

function feedButton(doc, f, nav) {
  const b = el(doc, 'button', 'xfs-feed');
  const kinds = KIND_TABS.filter(([k]) => f[`${k}_at`]).map(([, name]) => name).join(' · ');
  const name = el(doc, 'div', 'xfs-row');
  name.append(el(doc, 'span', 'xfs-label', f.label));
  const v = badge(doc, f.verified_handle, false, f.label);
  if (v) name.append(v);
  b.append(name, el(doc, 'div', 'xfs-muted xfs-small', `${kinds || 'No recent posts'} · active ${age(f.last_push_at, f.demo)}`));
  b.onclick = () => nav.openFeed(f.id);
  return b;
}

export async function renderDirectory(doc, mount, api, nav) {
  const list = el(doc, 'div');
  const more = moreButton(doc);
  const hint = el(doc, 'div', 'xfs-scope', 'Searches posts in every shared feed, and feed names. ' +
    'To search just one person’s feed, open it and use its own search box.');
  mount.replaceChildren(searchBox(doc, searchForm(doc, 'Search all feeds', '', q => nav.search(q)), hint), list);
  list.append(el(doc, 'div', 'xfs-note', 'Loading shared feeds…'));
  let next = null;
  async function load(first) {
    more.disabled = true;
    let data;
    try { data = await api.listFeeds({ before: next }); } catch (e) {
      if (first) list.replaceChildren(el(doc, 'div', 'xfs-note', `Could not load feeds: ${errorText(e)}`));
      else { more.disabled = false; more.textContent = 'Retry'; }
      return;
    }
    if (first) list.replaceChildren();
    more.remove();
    if (first && !data.feeds.length) list.append(el(doc, 'div', 'xfs-note', 'No feeds shared in the last 14 days.'));
    for (const f of data.feeds) list.append(feedButton(doc, f, nav));
    next = data.next;
    more.textContent = 'Load more';
    more.disabled = false;
    if (next) list.append(more);
  }
  more.onclick = () => load(false);
  await load(true);
}

// opts: { feed, feedLabel } to search within one feed.
export async function renderSearch(doc, mount, api, q, nav, opts = {}) {
  const { feed, feedLabel } = opts;
  const top = el(doc, 'div', 'xfs-feedhead');
  const back = backButton(doc, feed ? 'Back to feed' : 'All feeds', () => (feed ? nav.openFeed(feed) : nav.home()));
  const row = el(doc, 'div', 'xfs-row');
  row.append(back);
  top.append(row);
  // Always say what is being searched, and offer the other scope.
  const scope = el(doc, 'div', 'xfs-scope');
  if (feed) {
    const all = el(doc, 'button', 'xfs-chip', 'Search all feeds instead');
    all.onclick = () => nav.search(q);
    scope.append(doc.createTextNode('Results only from '), el(doc, 'b', null, feedLabel || 'one feed'), all);
  } else {
    scope.append(doc.createTextNode('Results from '), el(doc, 'b', null, 'all shared feeds'),
      doc.createTextNode('. To search one person’s feed only, open it and search there.'));
  }
  const feedsBox = el(doc, 'div');
  const posts = el(doc, 'div');
  const more = moreButton(doc);
  mount.replaceChildren(searchBox(doc, searchForm(doc, feed ? 'Search only this feed' : 'Search all feeds', q,
    nq => nav.search(nq, feed, feedLabel)), scope), top, feedsBox, posts);
  posts.append(el(doc, 'div', 'xfs-note', 'Searching…'));

  if (!feed) {
    api.listFeeds({ q, limit: 10 }).then(data => {
      if (!data.feeds.length) return;
      feedsBox.append(el(doc, 'div', 'xfs-h', 'Feeds'));
      for (const f of data.feeds) feedsBox.append(feedButton(doc, f, nav));
      feedsBox.append(el(doc, 'div', 'xfs-h', 'Posts'));
    }, () => {});
  }

  let offset = 0;
  async function load(first) {
    more.disabled = true;
    let data;
    try { data = await api.search(q, { feed, offset }); } catch (e) {
      if (first) posts.replaceChildren(el(doc, 'div', 'xfs-note', `Search failed: ${errorText(e)}`));
      else { more.disabled = false; more.textContent = 'Retry'; }
      return;
    }
    if (first) posts.replaceChildren();
    more.remove();
    if (first && !data.results.length) {
      posts.append(el(doc, 'div', 'xfs-note', `No posts match “${q}” in the last 14 days.`));
    }
    for (const r of data.results) {
      const card = renderTweet(doc, r.tweet);
      if (!card) continue;
      card.append(seenLine(doc, r.seen, nav, !!feed));
      posts.append(card);
    }
    offset = data.next;
    more.textContent = 'Load more';
    more.disabled = false;
    if (offset != null) posts.append(more);
  }
  more.onclick = () => load(false);
  await load(true);
}

function seenLine(doc, seen, nav, scoped) {
  const line = el(doc, 'div', 'xfs-seen', scoped ? 'Seen ' : 'Seen in ');
  const shown = scoped ? seen.slice(0, 1) : seen.slice(0, 3);
  let note = false;
  for (const s of shown) {
    const where = `${KIND_NAME[s.kind] || s.kind} · ${ago(s.session)}`;
    note ||= pastExpiry(s.session, s.demo);
    const chip = el(doc, 'button', 'xfs-chip');
    if (scoped) chip.textContent = where;
    else if (isHandle(s.verified)) chip.append(doc.createTextNode(`@${s.verified}`), goldCheck(doc, `Published by @${s.verified} (account verified)`),
      doc.createTextNode(` · ${where}`));
    else chip.textContent = `${s.label} · ${where}`;
    chip.onclick = () => nav.openFeed(s.feed_id, s.kind);
    line.append(chip);
  }
  if (!scoped && seen.length > shown.length) line.append(el(doc, 'span', null, `+${seen.length - shown.length} more`));
  if (note) line.append(el(doc, 'span', null, DEMO_NOTE));
  return line;
}

// opts: { kind, back(), onKind(kind), shareUrl, onSearch(q, label) }
export async function renderFeed(doc, mount, api, id, opts = {}) {
  let kind = opts.kind || null;
  let next = null;
  let lastSession = null;
  const head = el(doc, 'div', 'xfs-feedhead');
  const list = el(doc, 'div');
  const more = moreButton(doc);
  mount.replaceChildren(el(doc, 'div', 'xfs-note', 'Loading…'));

  function drawHead(feed) {
    const top = el(doc, 'div', 'xfs-row');
    if (opts.back) top.append(backButton(doc, 'All feeds', opts.back));
    top.append(el(doc, 'span', 'xfs-label', feed.label));
    const v = badge(doc, feed.verified_handle, true, feed.label);
    if (v) top.append(v);
    const tabs = el(doc, 'div', 'xfs-row');
    for (const [k, name] of KIND_TABS) {
      const t = el(doc, 'button', 'xfs-btn' + (k === kind ? ' on' : ''), name);
      t.disabled = !feed[`${k}_at`] && k !== kind;
      t.onclick = () => { if (k !== kind) { kind = k; opts.onKind?.(k); load(true); } };
      tabs.append(t);
    }
    if (opts.shareUrl) {
      const a = el(doc, 'a', 'xfs-small', 'Public link ↗');
      a.href = opts.shareUrl;
      a.target = '_blank';
      a.rel = 'noopener';
      tabs.append(a);
    }
    const who = v
      ? `Published by @${feed.verified_handle}, who proved control of that account on ${new Date(feed.verified_at).toLocaleDateString()}.`
      : 'The name is self-described and not verified.';
    head.replaceChildren(top, tabs, el(doc, 'div', 'xfs-muted xfs-small',
      `${who} Posts are shown as the publisher uploaded them; open one on X to check it. ` +
      (feed.demo ? 'This feed is kept beyond 14 days for demo purposes.' : 'Entries expire after 14 days.')));
    if (opts.onSearch) head.append(searchForm(doc, 'Search only this feed', '', q => opts.onSearch(q, feed.label)));
  }

  async function load(reset) {
    more.disabled = true;
    let data;
    try {
      data = await api.getFeed(id, kind, reset ? null : next);
    } catch (e) {
      const msg = e.status === 404 ? 'Feed not found. It may have been deleted.' : `Could not load feed: ${e.message}`;
      if (reset) mount.replaceChildren(el(doc, 'div', 'xfs-note', msg));
      else { more.disabled = false; more.textContent = 'Retry'; }
      return;
    }
    if (reset) {
      kind = data.kind;
      drawHead(data.feed);
      list.replaceChildren();
      lastSession = null;
      mount.replaceChildren(head, list);
    }
    more.remove();
    for (const it of data.items) {
      if (it.session !== lastSession) {
        list.append(el(doc, 'div', 'xfs-session', sessionLabel(it.session)));
        lastSession = it.session;
      }
      const card = renderTweet(doc, it.tweet);
      if (card) list.append(card);
    }
    if (reset && !data.items.length) list.append(el(doc, 'div', 'xfs-note', 'Nothing shared here in the last 14 days.'));
    next = data.next;
    more.textContent = 'Load more';
    more.disabled = false;
    if (next) list.append(more);
  }

  more.onclick = () => load(false);
  await load(true);
}
