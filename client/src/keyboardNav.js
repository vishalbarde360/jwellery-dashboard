// ─────────────────────────────────────────────────────────────────────────────────────────────
// Keyboard navigation for every form in the app (installed once in main.jsx).
//
//   ↓ / ↑      next / previous field (the field below / above on screen)
//   → / ←      field to the right / left (in a text box only when the cursor is already at its end / start)
//   Enter      text box   -> go to the next field (the last field still submits the form as before)
//              dropdown   -> opens the list; pick with ↑ ↓ and Enter, then it moves to the next field
//              checkbox   -> ticks / unticks it
//              button     -> presses it (normal browser behaviour)
//
// It never changes how a page looks, and it stays out of the way where the keys already mean something:
// a page's own arrow-key handling, date boxes, text areas (except at their first / last line), suggestion
// lists, and one-box forms such as the barcode scanner and searches (Enter still submits those at once).
// Add data-kbnav="off" to any element (or its parent) to switch this off there.
// ─────────────────────────────────────────────────────────────────────────────────────────────

const FIELD_SELECTOR = [
  'input:not([type=hidden])',
  'select',
  'textarea',
  'button',
  '[contenteditable="true"]',
].join(',');

const TEXT_TYPES = new Set(['text', 'search', 'tel', 'email', 'url', 'password', 'number', '']);
const DATE_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week']);

const isVisible = (el) => {
  if (!el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  const st = window.getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none';
};

// A field we may stop on: visible, enabled, reachable by Tab, and not a read-only "auto" box.
const canStop = (el) =>
  !el.disabled &&
  el.tabIndex !== -1 &&
  !(el.readOnly && el.tagName !== 'SELECT' && el.type !== 'checkbox' && el.type !== 'radio') &&
  !el.closest('[data-kbnav="off"]') &&
  isVisible(el);

// The group the keys move inside: the form, or else the nearest card / section / dialog.
function containerOf(el) {
  return el.closest('form') || el.closest('[data-kbnav-group], [role="dialog"], .card, section') || document.querySelector('main') || document.body;
}

const fieldsIn = (box) => [...box.querySelectorAll(FIELD_SELECTOR)].filter(canStop);

const isTextBox = (el) => el.tagName === 'INPUT' && TEXT_TYPES.has((el.getAttribute('type') || '').toLowerCase());

// Is the cursor at the very start / end of the text (with nothing selected)?
function caretAt(el, where) {
  try {
    const { selectionStart: s, selectionEnd: e, value } = el;
    if (s === null || s === undefined) return true; // type=number etc. have no cursor info: treat as at the edge
    if (s !== e) return false;
    return where === 'start' ? s === 0 : e === value.length;
  } catch {
    return true;
  }
}

// Pick the nearest field in a direction, using where the fields sit on screen.
function nearest(from, list, dir) {
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const el of list) {
    if (el === from) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2;
    const by = b.top + b.height / 2;
    const sameRow = b.top < a.bottom - 4 && b.bottom > a.top + 4;
    let ok = false;
    let main = 0;
    let cross = 0;
    if (dir === 'down') { ok = b.top >= a.bottom - 4; main = b.top - a.bottom; cross = Math.abs(bx - ax); }
    if (dir === 'up') { ok = b.bottom <= a.top + 4; main = a.top - b.bottom; cross = Math.abs(bx - ax); }
    if (dir === 'right') { ok = sameRow && bx > ax; main = b.left - a.right; cross = Math.abs(by - ay); }
    if (dir === 'left') { ok = sameRow && bx < ax; main = a.left - b.right; cross = Math.abs(by - ay); }
    if (!ok) continue;
    // For up / down prefer the closest row first, then the field most in line with the current one.
    const score = dir === 'up' || dir === 'down' ? Math.max(main, 0) * 4 + cross : Math.max(main, 0) + cross * 4;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

// Next / previous field in reading order (used when nothing sits in that direction).
function stepInOrder(from, list, delta) {
  const i = list.indexOf(from);
  if (i === -1) return null;
  return list[i + delta] || null;
}

function moveFocus(el) {
  if (!el) return false;
  el.focus({ preventScroll: false });
  if (isTextBox(el)) { try { el.select(); } catch { /* some types cannot be selected */ } }
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}

function go(from, dir) {
  const list = fieldsIn(containerOf(from));
  const spatial = nearest(from, list, dir);
  if (spatial) return moveFocus(spatial);
  return moveFocus(stepInOrder(from, list, dir === 'down' || dir === 'right' ? 1 : -1));
}

// Forms with a single typing box (barcode scanner, search, "open bill") keep Enter = submit.
function singleBoxForm(el) {
  const form = el.form || el.closest('form');
  if (!form) return false;
  const boxes = [...form.querySelectorAll('input, select, textarea')].filter((x) => canStop(x) && x.type !== 'checkbox' && x.type !== 'radio');
  return boxes.length <= 1;
}

// While a native dropdown is open, leave its arrow keys to the browser.
let pickingSelect = null;

function onKeyDown(e) {
  if (e.defaultPrevented || e.isComposing) return;
  const key = e.key;
  const el = document.activeElement;
  if (!el || el === document.body || !el.matches?.(FIELD_SELECTOR)) return;
  if (el.closest('[data-kbnav="off"]')) return;
  if (pickingSelect && pickingSelect !== el) pickingSelect = null;
  if (key === 'Escape' && pickingSelect === el) { pickingSelect = null; return; }
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(key)) return;

  const tag = el.tagName;
  const type = (el.getAttribute('type') || '').toLowerCase();

  if (tag === 'SELECT' && pickingSelect === el && key.startsWith('Arrow')) return;

  // ── Enter ──
  if (key === 'Enter') {
    if (tag === 'BUTTON' || tag === 'TEXTAREA' || el.isContentEditable) return; // normal behaviour
    if (tag === 'SELECT') {
      e.preventDefault();
      if (pickingSelect === el) {
        pickingSelect = null;
        go(el, 'down');
      } else {
        try {
          if (typeof el.showPicker !== 'function') throw new Error('Select picker is unavailable');
          el.showPicker();
          pickingSelect = el;
        } catch {
          pickingSelect = el; // older browsers: use the select's native arrow selection
        }
      }
      return;
    }
    if (type === 'checkbox' || type === 'radio') { e.preventDefault(); el.click(); return; }
    if (type === 'submit' || type === 'button' || type === 'reset') return;
    if (singleBoxForm(el)) return; // scanner / search: Enter submits right away
    // Last field of a form: keep Enter = submit, as before.
    const box = containerOf(el);
    const list = fieldsIn(box);
    const after = list.slice(list.indexOf(el) + 1);
    const nextField = after.find((x) => x.tagName !== 'BUTTON');
    if (nextField) {
      e.preventDefault();
      moveFocus(nextField);
      return;
    }
    if (el.form || el.closest('form')) return; // preserve normal submit for the last field in a form
    const action = after.find((x) => x.tagName === 'BUTTON');
    if (action) { e.preventDefault(); moveFocus(action); }
    return;
  }

  // ── Arrows ──
  if (DATE_TYPES.has(type)) return; // arrows change the date parts there
  if (type === 'range') return;
  if (tag === 'INPUT' && el.hasAttribute('list') && (key === 'ArrowDown' || key === 'ArrowUp')) return; // suggestion list
  if (type === 'radio') return; // arrows switch between radio options

  if (tag === 'TEXTAREA') {
    if (key === 'ArrowUp' && !caretAt(el, 'start')) return;
    if (key === 'ArrowDown' && !caretAt(el, 'end')) return;
    if (key === 'ArrowLeft' && !caretAt(el, 'start')) return;
    if (key === 'ArrowRight' && !caretAt(el, 'end')) return;
  }
  if (isTextBox(el)) {
    if (key === 'ArrowLeft' && !caretAt(el, 'start')) return;
    if (key === 'ArrowRight' && !caretAt(el, 'end')) return;
  }

  const dir = { ArrowDown: 'down', ArrowUp: 'up', ArrowLeft: 'left', ArrowRight: 'right' }[key];
  if (go(el, dir)) e.preventDefault();
}

let installed = false;
export function installKeyboardNav() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  // Bubble phase on document: a page that handles a key itself (and calls preventDefault) always wins.
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('focusin', (event) => {
    if (pickingSelect && pickingSelect !== event.target) pickingSelect = null;
  });
}
