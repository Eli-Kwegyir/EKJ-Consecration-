// Notes live only in this browser's storage on this device.
// Every change goes to two places: a quick draft (instant) and the main store.
// The draft is cleared once the main store confirms, so a crash cannot lose words.
const DB = 'consecration-notes', STORE = 'sessions', DRAFT = 'consecration.draft.';
let opening = null;

function open() {
  return opening ??= new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Storage did not answer')), 3000);
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('date', 'date');
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      db.onclose = () => { opening = null; };
      db.onversionchange = () => { db.close(); opening = null; };
      resolve(db);
    };
  }).catch((error) => { opening = null; throw error; });
}

// iOS can drop the storage connection while the app is in the background, so try twice.
async function run(mode, work) {
  for (let attempt = 1; ; attempt++) {
    try {
      const db = await open();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = work(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = tx.onerror = () => reject(tx.error || new Error('Storage stopped'));
      });
    } catch (error) {
      opening = null;
      if (attempt === 2) throw error;
    }
  }
}

function drafts() {
  const found = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key.startsWith(DRAFT)) continue;
      try { found.push(JSON.parse(localStorage.getItem(key))); } catch {}
    }
  } catch {}
  return found;
}

export function saveDraft(session) {
  try { localStorage.setItem(DRAFT + session.id, JSON.stringify(session)); return true; }
  catch { return false; }
}

export async function save(session) {
  const copy = { ...session };
  await run('readwrite', (store) => store.put(copy));
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT + copy.id));
    if (draft && draft.updatedAt <= copy.updatedAt) localStorage.removeItem(DRAFT + copy.id);
  } catch {}
}

// All of them, or none of them.
export const saveMany = (sessions) => run('readwrite', (store) => sessions.map((s) => store.put(s)).at(-1));

export async function remove(id) {
  await run('readwrite', (store) => store.delete(id));
  try { localStorage.removeItem(DRAFT + id); } catch {}
}

// Sessions from one date to another. Any draft newer than the stored copy wins.
export async function between(from, to) {
  let stored = [], failed = false;
  try { stored = await run('readonly', (store) => store.index('date').getAll(IDBKeyRange.bound(from, to))); }
  catch { failed = true; }
  const byId = new Map(stored.map((s) => [s.id, s]));
  for (const draft of drafts()) {
    if (draft.date < from || draft.date > to) continue;
    const known = byId.get(draft.id);
    if (!known || known.updatedAt < draft.updatedAt) {
      byId.set(draft.id, draft);
      if (!failed) save(draft).catch(() => {});
    }
  }
  return { sessions: [...byId.values()].sort((a, b) => a.createdAt - b.createdAt), failed };
}
