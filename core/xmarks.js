// Puts the gold check next to names on x.com itself when that X account publishes a verified feed: in post
// headers, quoted posts, user lists and hover cards (wherever a name links to the profile next to its @handle),
// and in the profile header. It goes after everything X shows there, such as its own checks and company logos.
// X's markup changes often, so this looks for a name and its @handle rather than for X's class names.

import { goldCheck } from './render.js';
import { isHandle } from './safe.js';

const MARK = 'data-xfs-check';
const SCAN_MS = 300;
const CLIMB = 7; // how far up from a name its @handle may be
// A name's @handle is never outside its own post, list entry or card.
const EDGE = 'article, li, [role="listitem"], [data-testid="cellInnerDiv"], [data-testid="HoverCard"], main, body';

const title = h => `@${h} publishes a verified feed on feeds`;

// The element to append the check to: the outermost ancestor of `name` that still doesn't contain the
// @handle, so the check lands after the name and anything X put beside it. `name` itself when its parent
// already has the @handle. Null when no @handle is close by (a "reposted" line, a mention), which is no header.
function slotFor(name, h) {
  const at = new RegExp(`@${h}(?![A-Za-z0-9_])`, 'i');
  if (at.test(name.textContent)) return null;
  let slot = name;
  for (let n = name.parentElement, i = 0; n && i < CLIMB; n = n.parentElement, i++) {
    if (at.test(n.textContent)) return slot;
    if (n.matches(EDGE)) break;
    slot = n;
  }
  return null;
}

function place(doc, slot, h, name) {
  const mark = slot === name ? (slot.nextElementSibling?.hasAttribute(MARK) ? slot.nextElementSibling : null)
    : [...slot.children].find(c => c.hasAttribute(MARK));
  if (mark?.getAttribute(MARK) === h.toLowerCase()) return;
  mark?.remove();
  const check = goldCheck(doc, title(h));
  check.setAttribute(MARK, h.toLowerCase());
  // Don't let a click on it open the profile when it sits inside X's link.
  check.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
  if (slot === name) name.after(check); else slot.append(check);
}

export function createNameMarker(doc, win) {
  let handles = new Set();
  let selector = '';
  let observer = null;
  let timer = null;

  function scan() {
    timer = null;
    for (const m of doc.querySelectorAll(`[${MARK}]`)) if (!handles.has(m.getAttribute(MARK))) m.remove();
    if (!handles.size) return;
    // Names that link to the profile ("/handle"), but not "@handle" links or bare avatars.
    for (const a of doc.querySelectorAll(selector)) {
      const text = a.textContent.trim();
      if (!text || text.startsWith('@')) continue;
      const h = a.getAttribute('href').slice(1);
      const slot = slotFor(a, h);
      if (slot) place(doc, slot, h, a);
    }
    // The profile header, where the name isn't a link: its first text is the name.
    const header = doc.querySelector('[data-testid="UserName"]');
    if (header) {
      const walk = doc.createTreeWalker(header, 4 /* NodeFilter.SHOW_TEXT */);
      let first = null;
      let h = null;
      for (let t = walk.nextNode(); t && !h; t = walk.nextNode()) {
        const s = t.nodeValue.trim();
        if (!s) continue;
        const m = s.match(/^@([A-Za-z0-9_]{1,15})$/);
        if (m) h = m[1];
        else first ||= t.parentElement;
      }
      if (h && first && handles.has(h.toLowerCase())) {
        const slot = slotFor(first, h);
        if (slot) place(doc, slot, h, first);
      }
    }
  }

  const schedule = () => { if (!timer) timer = win.setTimeout(scan, SCAN_MS); };

  return {
    // Replaces the list of X accounts that have a verified feed.
    set(list) {
      const valid = (list || []).filter(isHandle);
      handles = new Set(valid.map(h => h.toLowerCase()));
      selector = valid.map(h => `a[href="/${h}" i]`).join(',');
      if (handles.size && !observer && doc.body) {
        observer = new win.MutationObserver(schedule);
        observer.observe(doc.body, { childList: true, subtree: true });
      } else if (!handles.size && observer) {
        observer.disconnect();
        observer = null;
      }
      schedule();
    },
    scan,
  };
}
