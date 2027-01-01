import { between, remove, save, saveDraft } from './store.js';
import { apply, fromPlain, keepSimple, read, state, toPlain, write } from './format.js';

const $ = (id) => document.getElementById(id);
const OPEN = 'consecration.open', KIND = 'consecration.kind';
const KINDS = ['Meditation', 'Prayer', 'Holy Spirit', 'Dream or vision']; // each is its own page
const IDLE = 30 * 60 * 1000;

// Dates are always the phone's own calendar date, never UTC.
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const show = (d, options) => new Intl.DateTimeFormat('en-GB', options).format(d);
const today = () => iso(new Date());
function weekOf(day) {
  const d = fromIso(day);
  d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  return Array.from({ length: 7 }, () => { const s = iso(d); d.setDate(d.getDate() + 1); return s; });
}

let day = today();      // the date on screen
let knownToday = day;
let kind = 'Meditation'; // the page on screen
let sessions = [];      // everything written this week
let current = null;     // the session in the editor, or null when none is open
let lastEdit = 0;
let saveTimer = 0;
let loadFailed = false;
let saveFailed = false;
let seen = '';           // the writing area as last read
let drafted = true;     // whether the quick draft was kept

const blank = (s) => !s.text.trim() && !s.about.trim();
const kindOf = (s) => s.kind || 'Meditation'; // the first version allowed notes with no kind
const written = (k = kind) => sessions.filter((s) => s.date === day && kindOf(s) === k && !blank(s));
const makeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const rememberOpen = (id) => { try { id ? localStorage.setItem(OPEN, id) : localStorage.removeItem(OPEN); } catch {} };
const recallOpen = () => { try { return localStorage.getItem(OPEN); } catch { return null; } };

/* Drawing */

function drawHeader() {
  $('day-title').textContent = `${show(fromIso(day), { weekday: 'long' })}, ${show(fromIso(day), { day: 'numeric', month: 'long' })}`;
  const now = today();
  $('week').replaceChildren(...weekOf(day).map((date) => {
    const d = fromIso(date), has = sessions.some((s) => s.date === date && !blank(s));
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = date > now;
    button.classList.toggle('has', has);
    button.setAttribute('aria-pressed', date === day);
    button.setAttribute('aria-label', show(d, { weekday: 'long', day: 'numeric', month: 'long' }) + (has ? ', has notes' : ''));
    for (const [name, words] of [['letter', show(d, { weekday: 'narrow' })], ['number', d.getDate()], ['mark', '']]) {
      const span = document.createElement('span');
      span.className = name;
      span.textContent = words;
      button.append(span);
    }
    button.addEventListener('click', () => goTo(date));
    return button;
  }));
}

function drawSessions() {
  const rows = written().filter((s) => s !== current);
  $('sessions').replaceChildren(...rows.map((s) => {
    const button = document.createElement('button');
    button.type = 'button';
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = s.about.trim() || s.text.trim().split('\n')[0].replace(/^• /, '');
    const meta = document.createElement('span');
    meta.className = 'meta';
    const made = new Date(s.createdAt);
    const time = iso(made) === s.date ? show(made, { hour: 'numeric', minute: '2-digit', hour12: true }) : '';
    meta.textContent = time || 'Added later';
    button.append(title, meta);
    button.addEventListener('click', () => { leave(); edit(s); $('scroll').scrollTop = 0; });
    return button;
  }));
  $('empty').hidden = rows.length > 0;
  $('empty').textContent = `Nothing under ${kind} on this day.`;
}

function drawEditorState() {
  const empty = !current || blank(current);
  $('done').hidden = $('delete').hidden = empty;
}

function drawKinds() {
  for (const button of $('kinds').children) {
    const name = button.dataset.kind, has = written(name).length > 0;
    button.setAttribute('aria-pressed', name === kind);
    button.setAttribute('aria-label', name + (has ? ', has notes' : ''));
    button.classList.toggle('has', has);
  }
}

function drawProblem() {
  $('problem').hidden = !(saveFailed || loadFailed);
  $('copy').hidden = !saveFailed;
  $('problem-text').textContent = saveFailed
    ? 'Your words are not being saved. Copy them somewhere safe before you close this.'
    : 'Your earlier notes could not be opened. They have not been deleted. Close the app fully and open it again.';
}

/* Opening and closing a session */

function edit(session) {
  // Fresh fields every time, so late dictation or an undo can never carry words from one page to another.
  for (const id of ['about', 'text']) $(id).replaceWith($(id).cloneNode());
  current = session ?? { id: makeId(), date: day, kind, about: '', text: '', createdAt: Date.now(), updatedAt: 0 };
  $('about').value = current.about;
  write($('text'), current.lines ?? fromPlain(current.text));
  keepSimple($('text'));
  seen = $('text').innerHTML;
  $('text').classList.toggle('blank', !seen);
  $('status').textContent = blank(current) ? 'Saves as you write' : 'Saved on this device';
  rememberOpen(blank(current) ? null : current.id);
  $('editor').hidden = false;
  $('closed').hidden = true;
  drawEditorState();
  drawKinds();
  drawSessions();
}

// Puts the open session safely away without changing what is on screen.
function leave() {
  if (!current) return;
  document.activeElement?.blur();
  readFields();
  const session = current;
  flush();
  current = null;
  rememberOpen(null);
  if (blank(session)) {
    sessions = sessions.filter((s) => s !== session);
    if (session.updatedAt) remove(session.id).catch(() => {});
  }
}

function close() {
  leave();
  $('editor').hidden = true;
  $('closed').hidden = false;
  drawHeader();
  drawKinds();
  drawSessions();
  $('scroll').scrollTop = 0;
  $('day-title').focus({ preventScroll: true });
}

async function goTo(date) {
  leave();
  day = date;
  await load();
  // If this page is empty that day but another has notes, show the one with notes.
  if (!written().length) setKind(KINDS.find((k) => written(k).length) ?? kind);
  if (day === today() && !written().length) edit();
  else close();
}

function setKind(name) {
  kind = name;
  try { localStorage.setItem(KIND, name); } catch {}
}

// Turn to another kind's page: its latest notes that day, or a blank page.
function turnTo(name) {
  if (name === kind) return;
  leave();
  setKind(name);
  const notes = written();
  if (notes.length) edit(notes.at(-1));
  else if (day === today()) edit();
  else close();
  $('scroll').scrollTop = 0;
}

async function load() {
  const week = weekOf(day);
  const result = await between(week[0], week[6]);
  sessions = result.sessions;
  loadFailed = result.failed;
  drawHeader();
  drawProblem();
}

/* Saving */

// Reads what is on screen. The writing area is never changed while you type or dictate.
function readFields() {
  if (!current) return;
  const about = $('about').value, html = $('text').innerHTML;
  if (about === current.about && html === seen) return;
  seen = html;
  current.about = about;
  current.lines = read($('text'));
  current.text = toPlain(current.lines);
  $('text').classList.toggle('blank', !current.text && !current.lines.some((l) => l.bullet) && current.lines.length < 2);
  changed();
}

function changed() {
  const session = current;
  if (blank(session) && !session.updatedAt) { drawEditorState(); return; }
  const first = !session.updatedAt;
  if (first) session.createdAt = Math.max(Date.now(), ...sessions.filter((s) => s.date === day).map((s) => s.createdAt + 1));
  session.updatedAt = Math.max(Date.now(), session.updatedAt + 1);
  lastEdit = Date.now();
  if (!sessions.includes(session)) sessions.push(session);
  rememberOpen(session.id);
  if (first) { drawHeader(); drawKinds(); }
  drawEditorState();
  drafted = saveDraft(session);
  $('status').textContent = 'Saving';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 400);
}

async function flush() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  const session = current;
  if (!session?.updatedAt) return;
  const stamp = session.updatedAt, hadDraft = drafted;
  let stored = true;
  try { await save(session); } catch { stored = false; }
  saveFailed = !stored && !hadDraft;
  drawProblem();
  if (current === session && session.updatedAt === stamp)
    $('status').textContent = saveFailed ? 'Not saved' : 'Saved on this device';
}

/* Events */

for (const type of ['input', 'change', 'focusout', 'compositionend']) $('editor').addEventListener(type, readFields);
// Dictation does not always announce its last words, so also look once a second.
setInterval(readFields, 1000);

$('editor').addEventListener('keydown', (e) => {
  if (e.target.id === 'about' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('text').focus(); }
});
$('kinds').addEventListener('click', (e) => {
  if (e.target.dataset.kind) turnTo(e.target.dataset.kind);
});
$('done').addEventListener('click', close);
$('new').addEventListener('click', () => { edit(); $('text').focus(); });
$('delete').addEventListener('click', () => $('confirm').showModal());
$('confirm-no').addEventListener('click', () => $('confirm').close());
$('confirm-yes').addEventListener('click', async () => {
  $('confirm').close();
  clearTimeout(saveTimer);
  const session = current;
  try { await remove(session.id); }
  catch { $('status').textContent = 'Could not delete. Try again.'; return; }
  sessions = sessions.filter((s) => s !== session);
  current = null;
  rememberOpen(null);
  close();
});
$('copy').addEventListener('click', async () => {
  const words = [current.about, current.text].filter(Boolean).join('\n\n');
  try { await navigator.clipboard.writeText(words); $('copy').textContent = 'Copied'; }
  catch { getSelection().selectAllChildren($('text')); }
});

/* Formatting and the keyboard */

const writing = () => document.activeElement === $('text');
function drawTools() {
  const shown = writing() || $('tools').contains(document.activeElement);
  $('tools').hidden = !shown;
  if (shown) for (const button of $('tools').querySelectorAll('button')) button.setAttribute('aria-pressed', state[button.dataset.tool]());
}
document.addEventListener('selectionchange', drawTools);
document.addEventListener('focusin', drawTools);
document.addEventListener('focusout', () => setTimeout(drawTools));
// Pressing a button keeps your place in the words, and stops the screen shifting mid-tap.
document.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
$('tools').addEventListener('click', (e) => {
  const tool = e.target.closest('button')?.dataset.tool;
  if (!tool) return;
  if (!writing()) $('text').focus();
  apply[tool]();
  readFields();
  drawTools();
});

// Keeps the line being written in view, for typing and for dictation.
function followWords() {
  const selection = getSelection();
  if (!writing() || !selection.rangeCount || !selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  let spot = range.getClientRects()[0];
  if (!spot) {
    const at = range.startContainer.childNodes[range.startOffset] ?? range.startContainer;
    const element = at.nodeType === Node.ELEMENT_NODE ? at : at.parentElement;
    if (element === $('text')) return;
    spot = element.getBoundingClientRect();
  }
  const view = $('scroll').getBoundingClientRect();
  if (spot.bottom > view.bottom - 16) $('scroll').scrollTop += spot.bottom - view.bottom + 40;
  else if (spot.top < view.top) $('scroll').scrollTop -= view.top - spot.top + 16;
}
$('editor').addEventListener('input', () => requestAnimationFrame(followWords));

const screenView = window.visualViewport;
function fitKeyboard() {
  const root = document.documentElement, zoomed = Math.abs(screenView.scale - 1) > 0.01;
  const up = !zoomed && root.clientHeight - screenView.height > 120;
  const was = root.classList.contains('keyboard');
  // iOS pushes the page up to make room for the keyboard. Follow it, then put it back afterwards.
  if (!up && !zoomed && (scrollX || scrollY)) scrollTo(0, 0);
  root.style.setProperty('--height', `${screenView.height}px`);
  root.style.setProperty('--top', `${up ? screenView.pageTop : zoomed ? 0 : scrollY}px`);
  root.classList.toggle('keyboard', up);
  if (up && !was) requestAnimationFrame(followWords);
}
if (screenView) {
  for (const type of ['resize', 'scroll']) screenView.addEventListener(type, fitKeyboard);
  addEventListener('scroll', fitKeyboard);
  // iOS does not always report the keyboard closing, so check again once it has gone.
  document.addEventListener('focusout', () => { for (const wait of [100, 400, 800]) setTimeout(fitKeyboard, wait); });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { readFields(); flush(); return; }
  if (screenView) fitKeyboard();
  // A new day has begun. Move to it, unless you were writing within the last half hour.
  if (today() !== knownToday && Date.now() - lastEdit > IDLE) { knownToday = today(); goTo(knownToday); }
  else drawHeader();
});
addEventListener('pagehide', () => { readFields(); flush(); });

/* Start */

try { document.execCommand('styleWithCSS', false, false); document.execCommand('defaultParagraphSeparator', false, 'div'); } catch {}

const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
$('install').hidden = installed || !isPhone;

await load();
// Return to an unfinished session if the phone closed the app partway. Otherwise a fresh page.
try { if (KINDS.includes(localStorage.getItem(KIND))) kind = localStorage.getItem(KIND); } catch {}
const unfinished = sessions.find((s) => s.id === recallOpen() && s.date === day);
if (unfinished) kind = kindOf(unfinished);
edit(unfinished);
$('main').hidden = false;

navigator.storage?.persist?.().catch(() => {});
navigator.serviceWorker?.register('sw.js').catch(() => {});
