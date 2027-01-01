// One backup file with every note. Anyone can open it and read it like a document,
// and the app can restore from the copy of the notes tucked inside it.
import { between, saveMany } from './store.js';
import { fromPlain } from './format.js';

const LAST = 'consecration.backup', INSIDE = 'consecration-notes', VERSION = 1;
const LOOKS = ['b', 'i', 'u'], MARKS = 5;
const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function lastBackup() {
  try { return Number(localStorage.getItem(LAST)) || 0; } catch { return 0; }
}

/* Saving */

function body(lines) {
  let html = '', list = false;
  for (const { bullet, runs } of lines) {
    if (!!bullet !== list) { html += bullet ? '<ul>' : '</ul>'; list = !!bullet; }
    const words = runs.map((run) => {
      const text = LOOKS.reduce((text, k) => run[k] ? `<${k}>${text}</${k}>` : text, escape(run.t));
      return run.m ? `<mark class="m${Number(run.m)}">${text}</mark>` : text;
    }).join('');
    html += bullet ? `<li>${words}</li>` : `<p>${words || '<br>'}</p>`;
  }
  return html + (list ? '</ul>' : '');
}

function build(notes, help) {
  const sorted = [...notes].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
  const kept = sorted.map(({ id, date, kind, about, text, lines, createdAt, updatedAt }) => ({ id, date, kind, about, text, lines, createdAt, updatedAt }));
  const inside = JSON.stringify({ app: 'consecration', version: VERSION, savedAt: Date.now(), notes: kept }).replace(/</g, '\\u003c');
  let html = '', last = '';
  for (const s of sorted) {
    if (s.date !== last) html += `<h2>${escape(help.show(help.fromIso(s.date), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</h2>\n`;
    last = s.date;
    html += `<article><h3>${escape(s.about.trim() || help.kindOf(s))}</h3>${s.about.trim() ? `<p class="kind">${escape(help.kindOf(s))}</p>` : ''}${body(s.lines ?? fromPlain(s.text))}</article>\n`;
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Consecration backup, ${escape(help.show(new Date(), { day: 'numeric', month: 'long', year: 'numeric' }))}</title>
<style>
body{max-width:640px;margin:0 auto;padding:32px 24px;background:#fff;color:#211a1f;font:18px/1.55 Georgia,serif;overflow-wrap:anywhere}
h1{font-size:28px}h2{margin:40px 0 0;padding-top:16px;border-top:1px solid #cfc5cb;font-size:20px;color:#4a2740}h3{margin:20px 0 0;font-size:18px}
p{margin:0;white-space:pre-wrap}ul{margin:0;padding-left:24px}.kind{margin-bottom:8px;font-size:15px;color:#665c64}mark{background:#f2dc8c;color:inherit}.m2{background:#bfe0b4}.m3{background:#b5d6ef}.m4{background:#f3c0cf}.m5{background:#f5c99a}
</style>
</head>
<body>
<h1>Consecration</h1>
<p>${kept.length === 1 ? '1 note' : `${kept.length} notes`}, saved ${escape(help.show(new Date(), { day: 'numeric', month: 'long', year: 'numeric' }))}.</p>
${html}<script type="application/json" id="${INSIDE}">${inside}</script>
</body>
</html>
`;
}

// Opens the phone's share sheet, or downloads the file where there is none.
// Must run straight from a tap. Returns false if you cancelled.
export async function saveBackup(notes, help) {
  const at = Date.now();
  const file = new File([build(notes, help)], `consecration-backup-${help.today()}.html`, { type: 'text/html' });
  let shared = false;
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); shared = true; }
    catch (error) { if (error.name === 'AbortError') return false; }
  }
  if (!shared) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  try { localStorage.setItem(LAST, at); } catch {}
  return true;
}

/* Restoring */

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);

// Takes only what a note should hold, and nothing else a file might carry.
function check(s) {
  if (!s || typeof s.id !== 'string' || !/^[\w-]{1,64}$/.test(s.id) || typeof s.date !== 'string' || !isDate(s.date)) return null;
  if (typeof s.text !== 'string' || typeof s.about !== 'string' || typeof s.kind !== 'string') return null;
  if (!Number.isFinite(s.createdAt) || !Number.isFinite(s.updatedAt)) return null;
  const note = { id: s.id, date: s.date, kind: s.kind, about: s.about, text: s.text, createdAt: s.createdAt, updatedAt: s.updatedAt };
  if (Array.isArray(s.lines)) {
    note.lines = [];
    for (const line of s.lines) {
      if (!Array.isArray(line?.runs)) return null;
      const runs = [];
      for (const run of line.runs) {
        if (typeof run?.t !== 'string') return null;
        const clean = { t: run.t };
        for (const k of LOOKS) if (run[k]) clean[k] = 1;
        if (run.m) clean.m = Number.isInteger(run.m) && run.m >= 1 && run.m <= MARKS ? run.m : 1;
        runs.push(clean);
      }
      note.lines.push(line.bullet ? { bullet: true, runs } : { runs });
    }
  }
  return note;
}

// Adds what is missing and never removes anything. Where both have a note, the newer one stays.
// Returns what to tell you, and whether anything changed.
export async function restoreBackup(file) {
  let data;
  try {
    const page = new DOMParser().parseFromString(await file.text(), 'text/html');
    data = JSON.parse(page.getElementById(INSIDE).textContent);
    if (data.app !== 'consecration' || !Array.isArray(data.notes)) throw 0;
  } catch { return { message: 'That file is not a Consecration backup. Nothing was changed.' }; }
  if (data.version > VERSION) return { message: 'That backup came from a newer version of the app. Close the app, open it again, then try once more.' };

  const good = data.notes.map(check).filter(Boolean), damaged = data.notes.length - good.length;
  const { sessions, failed } = await between('0000', '9999');
  if (failed) return { message: 'Your notes on this device could not be opened, so nothing was restored. Close the app fully and try again.' };
  const here = new Map(sessions.map((s) => [s.id, s.updatedAt]));
  const wanted = good.filter((s) => !(here.get(s.id) >= s.updatedAt));
  try { if (wanted.length) await saveMany(wanted); }
  catch { return { message: 'The backup could not be restored. Nothing was changed.' }; }

  const count = (n) => n === 1 ? '1 note' : `${n} notes`;
  const same = good.length - wanted.length;
  const parts = [wanted.length ? `${count(wanted.length)} restored.` : 'Nothing to restore.'];
  if (same) parts.push(`${count(same)} already here.`);
  if (damaged) parts.push(`${count(damaged)} could not be read.`);
  return { message: parts.join(' '), changed: wanted.length > 0 };
}
