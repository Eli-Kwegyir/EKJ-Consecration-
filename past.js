// All days: a month calendar, the notes of that month, and search across everything.
import { between } from './store.js';
import { lastBackup, restoreBackup, saveBackup } from './export.js';

const $ = (id) => document.getElementById(id);
const MOST = 100; // search results shown at once
let notes = [], month = '', query = '', open = () => {}, help = null, complete = false;

// Makes accents, capitals and curly quotes irrelevant, keeping every letter in its place.
const fold = (text) => Array.from(text.normalize('NFC').split(''), (c) => {
  if (c === '’' || c === '‘') return "'";
  const plain = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return plain.length === 1 ? plain : c;
}).join('');
const firstLine = (s) => s.text.trim().split('\n')[0].replace(/^• /, '');
const nameOf = (s) => s.about.trim() || firstLine(s);
const monthName = (m, year = true) => help.show(help.fromIso(`${m}-01`), { month: 'long', ...(year && { year: 'numeric' }) });

export function setUp(helpers) {
  help = helpers;
  open = helpers.open;
  $('before').addEventListener('click', () => step(-1));
  $('after').addEventListener('click', () => step(1));
  $('search').addEventListener('input', () => { query = $('search').value.trim(); drawPast(); $('scroll').scrollTop = 0; });
  $('search').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('search').blur(); });
  $('save-backup').addEventListener('click', async () => {
    tell('');
    if (await saveBackup(notes, help)) drawBackup();
  });
  // Sends only the app's address, never a note.
  $('send-link').addEventListener('click', async () => {
    const said = $('share-result'), url = new URL('./', location.href).href;
    said.textContent = '';
    if (navigator.share) {
      try { await navigator.share({ title: document.title, url }); return; }
      catch (error) { if (error.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); said.textContent = 'Link copied'; }
    catch { said.textContent = url; }
  });
  $('restore').addEventListener('click', () => $('restore-file').click());
  $('restore-file').addEventListener('change', async () => {
    const file = $('restore-file').files[0];
    $('restore-file').value = '';
    if (!file) return;
    tell('Restoring');
    const { message, changed } = await restoreBackup(file);
    if (changed) { await loadPast(month); drawPast(); }
    tell(message);
  });
  $('clear').addEventListener('click', () => { clearSearch(); drawPast(); });
}

const tell = (message) => { $('backup-result').textContent = message; };

export function clearSearch() { $('search').value = query = ''; }

// Returns false if the notes could not be opened.
export async function loadPast(day) {
  const { sessions, failed } = await between('0000', '9999');
  notes = sessions.filter((s) => s.text.trim() || s.about.trim())
    .sort((a, b) => b.date.localeCompare(a.date) || a.createdAt - b.createdAt);
  for (const s of notes) {
    s.long = help.show(help.fromIso(s.date), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    s.words = fold([s.about, s.text, help.kindOf(s), s.long].join('\n'));
  }
  month = day.slice(0, 7);
  complete = !failed;
  tell('');
  $('share-result').textContent = '';
  return !failed;
}

function step(by) {
  const d = help.fromIso(`${month}-01`);
  d.setMonth(d.getMonth() + by);
  month = help.iso(d).slice(0, 7);
  drawPast();
  $('scroll').scrollTop = 0;
}

export function drawPast() {
  const searching = query !== '';
  const now = help.today();
  $('day-title').textContent = searching ? 'Search' : monthName(month);
  $('before').hidden = $('after').hidden = $('month').hidden = searching;
  $('after').disabled = month >= now.slice(0, 7);
  $('clear').hidden = !searching;
  $('look').hidden = $('backup').hidden = $('share').hidden = searching;
  drawBackup();
  if (searching) drawResults(); else { drawMonth(now); drawList(); }
}

function drawBackup() {
  const at = lastBackup();
  // Never make a backup that looks whole but is not.
  $('save-backup').disabled = !complete || !notes.length;
  $('backup-info').textContent = at ? `Last saved ${help.show(new Date(at), { day: 'numeric', month: 'long', year: 'numeric' })}` : '';
}

function drawMonth(now) {
  const first = help.fromIso(`${month}-01`), days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const has = new Set(notes.map((s) => s.date));
  const letters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((letter) => make('span', 'letter', letter));
  for (const l of letters) l.setAttribute('aria-hidden', 'true');
  const gaps = Array.from({ length: (first.getDay() + 6) % 7 }, () => make('span'));
  const dates = Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  $('month').replaceChildren(...letters, ...gaps, ...dates.map((date) =>
    help.dateButton(date, { has: has.has(date), chosen: date === now })));
}

function make(tag, name = '', words = '') {
  const e = document.createElement(tag);
  if (name) e.className = name;
  e.textContent = words;
  return e;
}

function row(s, parts) {
  const button = make('button');
  button.type = 'button';
  button.append(...parts);
  button.addEventListener('click', () => open(s));
  return button;
}

function drawList() {
  const list = notes.filter((s) => s.date.startsWith(month));
  let last = '';
  $('notes').className = 'by-day';
  $('notes').replaceChildren(...list.map((s) => {
    const words = make('span', 'words'), same = s.date === last;
    last = s.date;
    const weekday = help.show(help.fromIso(s.date), { weekday: 'long' });
    words.append(make('span', 'title', nameOf(s)), make('span', 'meta', `${weekday}, ${help.kindOf(s)}`));
    const number = make('span', 'day', same ? '' : Number(s.date.slice(8)));
    const button = row(s, [number, words]);
    button.setAttribute('aria-label', `${nameOf(s)}. ${s.long}, ${help.kindOf(s)}`);
    return button;
  }));
  $('notes-info').textContent = list.length ? ''
    : notes.length ? `Nothing written in ${monthName(month, false)}.`
      : 'Nothing written yet. Your notes will be listed here by date.';
}

// Words with the searched parts in bold.
function marked(name, text, wanted) {
  const span = make('span', name), plain = fold(text);
  text = text.normalize('NFC');
  let at = 0;
  while (at < text.length) {
    let next = -1, length = 0;
    for (const w of wanted) {
      const i = plain.indexOf(w, at);
      if (i >= 0 && (next < 0 || i < next || (i === next && w.length > length))) { next = i; length = w.length; }
    }
    if (next < 0) break;
    span.append(text.slice(at, next), make('b', '', text.slice(next, next + length)));
    at = next + length;
  }
  span.append(text.slice(at));
  return span;
}

// A few words from around the first match.
function glimpse(s, wanted) {
  const text = s.text.normalize('NFC').replace(/\s+/g, ' ').trim(), plain = fold(text);
  const found = wanted.map((w) => plain.indexOf(w)).filter((i) => i >= 0);
  const at = found.length ? Math.min(...found) : 0;
  let from = Math.max(0, at - 40);
  if (from) from = text.indexOf(' ', from) + 1 || from;
  if (from > at) from = at;
  const part = text.slice(from, from + 130);
  return (from ? '…' : '') + part + (from + 130 < text.length ? '…' : '');
}

function drawResults() {
  const wanted = fold(query).split(/\s+/).filter(Boolean);
  const found = notes.filter((s) => wanted.every((w) => s.words.includes(w)));
  $('notes').className = '';
  $('notes').replaceChildren(...found.slice(0, MOST).map((s) => {
    const date = help.show(help.fromIso(s.date), { day: 'numeric', month: 'long', year: 'numeric' });
    const parts = [marked('title', nameOf(s), wanted), make('span', 'meta', `${date}, ${help.kindOf(s)}`)];
    const text = glimpse(s, wanted);
    if (text && text !== nameOf(s)) parts.push(marked('glimpse', text, wanted));
    return row(s, parts);
  }));
  $('notes-info').textContent = !found.length ? `Nothing found for “${query}”. Try fewer words.`
    : found.length > MOST ? `${found.length} notes. Showing the newest ${MOST}.`
      : found.length === 1 ? '1 note' : `${found.length} notes`;
}
