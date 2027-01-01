// Drives the real app in a phone-sized browser. Set SHOTS=<folder> to keep screenshots.
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const assert = require('assert');
const PORT = 8123, URL_ = `http://localhost:${PORT}/`;
const shots = process.env.SHOTS;
const phone = { ...devices['iPhone 14'], defaultBrowserType: undefined };
const tests = [];
// Presses a button on the formatting bar. Highlight opens its colours: yellow, or None when it is on.
async function press(page, t, mark) {
  // selectionchange arrives a moment after the selection does
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));
  const on = await page.getAttribute(`[data-tool=${t}]`, 'aria-pressed') === 'true';
  await page.click(`[data-tool=${t}]`);
  if (t === 'highlight') await page.click(`[data-mark="${mark ?? (on ? 0 : 1)}"]`);
}
const test = (name, run, setup) => tests.push({ name, run, setup });

test('opens on today with a blank page, and says to install', async ({ page, shot }) => {
  assert.equal(await page.textContent('#day-title'), 'Friday, 1 January');
  assert(await page.isVisible('#text') && await page.isVisible('#install'));
  assert(await page.isHidden('#done'));
  assert.equal(await page.locator('#week button:disabled').count(), 2);
  await shot('first-open');
});
test('words survive an immediate crash, and the session reopens', async ({ page }) => {
  await page.click('[data-kind=Prayer]');
  await page.fill('#about', 'Trust');
  await page.locator('#text').pressSequentially('Every word');
  await page.reload(); // no pause: the autosave delay has not passed
  await page.waitForSelector('#text');
  assert.equal(await page.innerText('#text'), 'Every word');
  assert.equal(await page.inputValue('#about'), 'Trust');
  assert.equal(await page.getAttribute('[data-kind=Prayer]', 'aria-pressed'), 'true');
});
test('dictated text that fires no event is still saved', async ({ page }) => {
  await page.evaluate(() => { document.getElementById('text').textContent = 'Spoken quietly'; });
  await page.waitForTimeout(1800);
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await page.innerText('#text'), 'Spoken quietly');
});
test('several sessions in one day, reopen, edit, delete', async ({ page, shot }) => {
  await page.click('[data-kind=Meditation]');
  await page.fill('#about', 'Psalm 46');
  await page.fill('#text', 'Morning words');
  await page.click('#done');
  await page.click('#new');
  await page.fill('#about', 'Starting the year in quiet');
  await page.fill('#text', 'Sat by the window before the house woke up. It took a while to settle.\n\nI kept coming back to one word: trust.');
  await page.waitForFunction(() => document.getElementById('status').textContent === 'Saved on this device');
  await shot('writing');
  await page.click('#done');
  assert.equal(await page.locator('#sessions button').count(), 2);
  await shot('day');
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await page.innerText('#text'), ''); // finished sessions stay closed
  assert.equal(await page.locator('#sessions button').count(), 2);
  await page.click('#sessions button:first-child');
  assert.equal(await page.innerText('#text'), 'Morning words');
  await page.fill('#text', 'Morning words, edited');
  await page.click('#sessions button'); // straight to the other one, no Done
  assert.match(await page.innerText('#text'), /^Sat by/);
  await page.click('#sessions button');
  assert.equal(await page.innerText('#text'), 'Morning words, edited');
  await page.click('#delete');
  await shot('delete');
  await page.click('#confirm-yes');
  await page.waitForSelector('#closed:not([hidden])');
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await page.locator('#sessions button').count(), 1);
});
test('notes stay with their own date', async ({ page, shot }) => {
  await page.click('#week button:nth-child(3)');
  await page.waitForSelector('#empty:not([hidden])');
  await shot('empty-day');
  await page.click('#new');
  await page.fill('#text', 'For Wednesday');
  await page.click('#week button:nth-child(5)');
  await page.waitForFunction(() => document.getElementById('day-title').textContent.startsWith('Friday'));
  assert.equal(await page.locator('#sessions button').count(), 0);
  await page.click('#week button:nth-child(3)');
  await page.waitForSelector('#sessions button');
  assert(await page.locator('#week button:nth-child(3).has').count());
});
test('installed app: whole session fits on one screen', async ({ page, shot }) => {
  assert(await page.isHidden('#install'));
  await shot('installed-blank');
  await page.click('[data-kind=Meditation]');
  await page.fill('#about', 'Starting the year in quiet');
  await page.fill('#text', 'Sat by the window before the house woke up. It took a while to settle.');
  await page.waitForFunction(() => document.getElementById('status').textContent === 'Saved on this device');
  await shot('installed-writing');
  const end = await page.evaluate(() => document.getElementById('done').getBoundingClientRect().bottom - innerHeight);
  assert(end <= 0, `Done is ${end}px below the screen`);
}, async (page) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
});
test('each kind is its own page with its own notes', async ({ page, shot }) => {
  const turn = (k) => page.click(`[data-kind="${k}"]`);
  const text = () => page.innerText('#text');
  await page.locator('#text').pressSequentially('Meditation words');
  await turn('Prayer'); // at once, before the autosave delay
  assert.equal(await text(), '');
  assert.equal(await page.inputValue('#about'), '');
  await page.fill('#text', 'Prayer words');
  await shot('prayer-page');
  await turn('Dream or vision');
  assert.equal(await text(), '');
  await turn('Meditation');
  assert.equal(await text(), 'Meditation words');
  await turn('Prayer');
  assert.equal(await text(), 'Prayer words');
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await text(), 'Prayer words');
  await turn('Meditation');
  assert.equal(await text(), 'Meditation words');
  assert.equal(await page.locator('#kinds .has').count(), 2);
  // Looking at another day, then back, lands on a page that has notes
  await turn('Holy Spirit');
  await page.click('#week button:nth-child(3)');
  await page.waitForSelector('#empty:not([hidden])');
  await page.click('#week button:nth-child(5)');
  await page.waitForSelector('#sessions button');
});
test('words arriving late do not land on the next page', async ({ page }) => {
  await page.fill('#text', 'Meditation words');
  await page.evaluate(() => {
    const old = document.getElementById('text');
    document.querySelector('[data-kind=Prayer]').click();
    old.append(' late'); old.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(1300);
  assert.equal(await page.innerText('#text'), '');
});
test('a note from the first version with no kind is still there', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('consecration.draft.old', JSON.stringify({ id: 'old', date: '2027-01-01', kind: '', about: 'Early', text: 'Early words', createdAt: 1, updatedAt: 2 })));
  await page.reload();
  await page.click('#sessions button');
  assert.equal(await page.innerText('#text'), 'Early words');
});
test('the date stays in view while a long note scrolls', async ({ page, shot }) => {
  await page.fill('#text', 'A line of words that goes on. '.repeat(80));
  await page.evaluate(() => document.getElementById('scroll').scrollTop = 700);
  await shot('scrolled');
  assert.equal(await page.evaluate(() => document.getElementById('top').getBoundingClientRect().top), 0);
}, (page) => page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true })));
const fakeKeyboard = (page) => page.addInitScript(() => {
  Object.defineProperty(navigator, 'standalone', { value: true });
  const view = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 });
  Object.defineProperty(view, 'pageTop', { get: () => scrollY });
  Object.defineProperty(window, 'visualViewport', { value: view });
  window.keyboard = (up) => { view.height = up ? 440 : innerHeight; view.dispatchEvent(new Event('resize')); };
});
test('bold, highlight and bullets are kept', async ({ page, shot }) => {
  const tool = (t) => press(page, t);
  const type = (t) => page.keyboard.type(t);
  await page.fill('#about', 'Psalm 46');
  await page.click('#text');
  await page.evaluate(() => keyboard(true));
  await type('Be '); await tool('bold'); await type('still'); await tool('bold'); await type(' and ');
  await tool('highlight'); await type('know'); await tool('highlight'); await type(' today');
  await page.keyboard.press('Enter');
  await tool('bullets'); await type('Rest'); await page.keyboard.press('Enter'); await type('Listen');
  assert.equal(await page.getAttribute('[data-tool=bullets]', 'aria-pressed'), 'true');
  await shot('formatting');
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await type('After');
  const look = () => page.evaluate(async () => JSON.stringify((await import('./format.js')).read(document.getElementById('text'))));
  const want = JSON.stringify([{ runs: [{ t: 'Be ' }, { t: 'still', b: 1 }, { t: ' and ' }, { t: 'know', m: 1 }, { t: ' today' }] },
    { bullet: true, runs: [{ t: 'Rest' }] }, { bullet: true, runs: [{ t: 'Listen' }] }, { runs: [{ t: 'After' }] }]);
  assert.equal(await look(), want);
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await look(), want);
  // Select a highlighted word and take the highlight off again
  await page.dblclick('#text span'); await tool('highlight');
  assert(!(await look()).includes('"m"'));
  await page.click('#theme'); await page.dblclick('#text b'); await tool('highlight');
  await page.evaluate(() => getSelection().collapseToEnd());
  await shot('formatting-dark');
}, fakeKeyboard);
test('with the keyboard up, the bar sits above it and the words stay in view', async ({ page, shot }) => {
  await page.click('#text');
  await page.evaluate(() => keyboard(true));
  for (let i = 0; i < 25; i++) { await page.keyboard.type('Line ' + i); await page.keyboard.press('Enter'); }
  await page.keyboard.type('Last line');
  await page.waitForTimeout(100);
  const m = await page.evaluate(() => {
    const box = (e) => e.getBoundingClientRect();
    return { tools: box(document.getElementById('tools')), top: box(document.getElementById('top')).top, last: box(document.getElementById('text').lastElementChild).bottom, page: scrollY };
  });
  await shot('keyboard-long');
  assert.equal(m.top, 0); assert.equal(m.page, 0);
  assert(Math.abs(m.tools.bottom - 440) < 1 && m.last <= m.tools.top, JSON.stringify(m));
  assert(await page.isHidden('#strip'));
  await page.evaluate(() => { document.activeElement.blur(); keyboard(false); });
  await page.waitForSelector('#tools', { state: 'hidden' });
  assert(await page.isVisible('#strip'));
}, fakeKeyboard);
test('the app cannot get stuck pushed up after the keyboard closes', async ({ page }) => {
  const top = () => page.evaluate(() => document.getElementById('top').getBoundingClientRect().top);
  await page.click('#text');
  await page.keyboard.type('Words');
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 0, 'there is empty space to slide into');
  // Do what iOS does: push the page up for the keyboard, then leave it there
  await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;top:0;height:3000px;width:1px'; document.body.append(d); });
  await page.evaluate(() => { scrollTo(0, 180); keyboard(true); });
  assert.equal(await top(), 0);
  await page.evaluate(() => { document.activeElement.blur(); keyboard(false); });
  assert.equal(await top(), 0);
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert(await page.isVisible('#strip'));
  // And if the closing is never announced
  await page.click('#text');
  await page.evaluate(() => { scrollTo(0, 180); visualViewport.height = innerHeight; document.activeElement.blur(); });
  await page.waitForTimeout(500);
  assert.equal(await top(), 0);
  assert.equal(await page.evaluate(() => scrollY), 0);
}, fakeKeyboard);
test('italic and underline are kept, alone and together', async ({ page, shot }) => {
  const tool = (t) => press(page, t), type = (t) => page.keyboard.type(t);
  await page.fill('#about', 'Psalm 46');
  await page.click('#text');
  await page.evaluate(() => keyboard(true));
  await type('Be '); await tool('italic'); await type('still'); await tool('italic'); await type(' and ');
  await tool('underline'); await type('know'); await tool('underline'); await type(' ');
  for (const t of ['bold', 'italic', 'underline', 'highlight']) await tool(t);
  await type('all'); await tool('highlight'); await type('three');
  await shot('italic-underline');
  const look = () => page.evaluate(async () => JSON.stringify((await import('./format.js')).read(document.getElementById('text'))[0].runs));
  const want = JSON.stringify([{ t: 'Be ' }, { t: 'still', i: 1 }, { t: ' and ' }, { t: 'know', u: 1 }, { t: ' ' }, { t: 'all', b: 1, i: 1, u: 1, m: 1 }, { t: 'three', b: 1, i: 1, u: 1 }]);
  assert.equal(await look(), want);
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await look(), want);
}, fakeKeyboard);
const seed = async (page, list) => {
  await page.evaluate((list) => list.forEach(([date, kind, about, text], i) => localStorage.setItem('consecration.draft.s' + i,
    JSON.stringify({ id: 's' + i, date, kind, about, text, createdAt: new Date(date + 'T07:00').getTime() + i, updatedAt: 1 }))), list);
  await page.reload();
  await page.waitForSelector('#text');
};
const SAMPLE = [
  ['2026-12-31', 'Prayer', 'Giving thanks for the year', 'Went back through the months one at a time.'],
  ['2026-12-31', 'Dream or vision', '', 'A wide field at dawn\nNobody else was there.'],
  ['2026-12-30', 'Meditation', 'Psalm 46', 'Stayed with the words “be still” for most of it. God’s quiet.'],
  ['2026-12-25', 'Meditation', 'Luke 2', 'Read it slowly, twice. ' + 'Before anyone was up. '.repeat(10) + 'Then José called about the café.'],
  ['2026-11-08', 'Holy Spirit', 'Asking about the next step', 'Mostly quiet.'],
  ['2025-03-02', 'Prayer', 'Family', 'Prayed for each person by name.'],
];
const standalone = async (page) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
};
test('all days: month calendar, list, opening a note and coming back', async ({ page, shot }) => {
  await seed(page, SAMPLE);
  await page.fill('#text', 'Today');
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  await page.waitForSelector('#past:not([hidden])');
  assert.equal(await page.textContent('#day-title'), 'January 2027');
  assert.equal(await page.locator('#notes button').count(), 1);
  assert(await page.isDisabled('#after'));
  await page.click('#before');
  assert.equal(await page.textContent('#day-title'), 'December 2026');
  assert.equal(await page.locator('#notes button').count(), 4);
  assert.deepEqual(await page.locator('#notes .day').allTextContents(), ['31', '', '30', '25']);
  assert.deepEqual(await page.locator('#month .has .number').allTextContents(), ['25', '30', '31']);
  // 1 December 2026 is a Tuesday: seven letters, one gap, then the 1st
  assert.equal(await page.textContent('#month > :nth-child(9) .number'), '1');
  await shot('past');
  await page.click('#theme'); await shot('past-dark');
  await page.click('#notes button:nth-child(2)');
  await page.waitForSelector('#main:not([hidden])');
  assert.equal(await page.textContent('#day-title'), 'Thu, 31 December 2026');
  assert.match(await page.innerText('#text'), /^A wide field/);
  assert.equal(await page.getAttribute('[data-kind="Dream or vision"]', 'aria-pressed'), 'true');
  await page.click('#text'); await page.keyboard.press('Control+End'); await page.keyboard.type(' Edited');
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  await page.click('#month button:has-text("30")');
  await page.waitForSelector('#sessions button');
  assert.equal(await page.textContent('#sessions .title'), 'Psalm 46');
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  await page.click('#before');
  await page.waitForSelector('#notes button');
  await page.click('#write');
  await page.waitForFunction(() => document.getElementById('day-title').textContent === 'Friday, 1 January');
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  await page.fill('#search', 'edited');
  assert.equal(await page.locator('#notes button').count(), 1);
}, standalone);
test('search finds words, kinds, dates, accents and apostrophes', async ({ page, shot }) => {
  await seed(page, SAMPLE);
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  const find = async (words) => { await page.fill('#search', words); return page.locator('#notes .title').allTextContents(); };
  assert.deepEqual(await find('still'), ['Psalm 46']);
  assert.deepEqual(await find("god's"), ['Psalm 46']);
  assert.deepEqual(await find('cafe JOSE'), ['Luke 2']);
  assert.match(await page.textContent('#notes .glimpse'), /^….*José called about the café\.$/);
  assert.deepEqual(await find('dream'), ['A wide field at dawn']);
  assert.deepEqual(await find('march 2025'), ['Family']);
  assert.deepEqual(await find('quiet'), ['Psalm 46', 'Asking about the next step']);
  await shot('search');
  await find('zebra');
  assert.equal(await page.textContent('#notes-info'), 'Nothing found for “zebra”. Try fewer words.');
  await shot('search-none');
  await page.click('#clear');
  assert(await page.isVisible('#month'));
  await find('<img src=x>');
  assert.equal(await page.locator('#past img').count(), 0);
  await find('family');
  await page.click('#notes button');
  await page.waitForFunction(() => document.getElementById('day-title').textContent === 'Sun, 2 March 2025');
  assert.match(await page.innerText('#text'), /^Prayed/);
}, standalone);
test('all days when nothing is written', async ({ page, shot }) => {
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  await page.waitForSelector('#past:not([hidden])');
  assert.match(await page.textContent('#notes-info'), /^Nothing written yet/);
  await shot('past-empty');
}, standalone);
test('a year of daily notes stays quick', async ({ page }) => {
  await page.evaluate(() => new Promise((done) => {
    const open = indexedDB.open('consecration-notes', 1);
    open.onsuccess = () => {
      const tx = open.result.transaction('sessions', 'readwrite');
      for (let i = 0; i < 1000; i++) {
        const d = new Date(2026, 11, 31 - (i >> 1), 12), date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        tx.objectStore('sessions').put({ id: 'y' + i, date, kind: 'Prayer', about: 'Day ' + i, text: 'Some quiet words here. '.repeat(60), createdAt: i, updatedAt: 1 });
      }
      tx.oncomplete = done;
    };
  }));
  const took = await page.evaluate(async () => {
    const t = (await import('./app.js'), performance).now.bind(performance);
    const a = t(); document.getElementById('all').click();
    while (document.getElementById('past').hidden) await new Promise((r) => setTimeout(r, 5));
    const b = t(), s = document.getElementById('search'); s.value = 'quiet'; s.dispatchEvent(new Event('input'));
    return [b - a, t() - b];
  });
  console.log('     opening and searching 1000 notes, ms:', took.map(Math.round).join(', '));
  assert.equal(await page.textContent('#notes-info'), '1000 notes. Showing the newest 100.');
  assert(took[0] < 2000 && took[1] < 300);
});
const RICH = { id: 'rich-1', date: '2026-12-24', kind: 'Dream or vision', about: 'Tags & <b>signs</b>', createdAt: 5, updatedAt: 6,
  text: '</script><img src=x onerror=alert(1)>\n• One', lines: [{ runs: [{ t: '</script><img src=x onerror=alert(1)>', b: 1, m: 1 }] }, { bullet: true, runs: [{ t: 'One', i: 1, u: 1 }] }] };
const seedRich = async (page) => {
  await page.evaluate((note) => localStorage.setItem('consecration.draft.' + note.id, JSON.stringify(note)), RICH);
  await seed(page, SAMPLE);
};
const everything = (page) => page.evaluate(async () => (await (await import('./store.js')).between('0000', '9999')).sessions.sort((a, b) => a.id < b.id ? -1 : 1));
const info = (page) => page.textContent('#backup-info');
test('backup: save, lose everything, restore it all', async ({ page, context, shot }) => {
  await seedRich(page);
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  assert.equal(await info(page), '');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-backup')]);
  assert.equal(download.suggestedFilename(), 'consecration-backup-2027-01-01.html');
  const file = await download.path(), before = await everything(page);
  assert.equal(before.length, 7);
  assert.match(await info(page), /^Last saved 1 January 2027$/);
  await shot('backup');
  // The file reads as a document, with nothing in it able to run
  const reader = await context.newPage();
  await reader.setContent(require('fs').readFileSync(file, 'utf8'));
  assert.equal(await reader.locator('article').count(), 7);
  assert.equal(await reader.locator('img').count(), 0);
  assert.equal(await reader.locator('mark b, b mark').count() > 0 || await reader.locator('mark').count() === 1, true);
  if (shots) await reader.screenshot({ path: `${shots}/backup-file.png` });
  await reader.close();
  // A new phone
  await page.evaluate(() => new Promise((done) => { localStorage.clear(); const r = indexedDB.deleteDatabase('consecration-notes'); r.onsuccess = done; }));
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal((await everything(page)).length, 0);
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  assert(await page.isDisabled('#save-backup'));
  await page.setInputFiles('#restore-file', { name: 'b.html', mimeType: 'text/html', buffer: require('fs').readFileSync(file) });
  await page.waitForFunction(() => /restored/.test(document.getElementById('backup-result').textContent));
  assert.equal(await page.textContent('#backup-result'), '7 notes restored.');
  assert.deepEqual(await everything(page), before);
  await shot('restored');
  await page.click('#before'); await page.click('#notes button:has-text("signs")');
  await page.waitForSelector('#main:not([hidden])');
  assert.equal(await page.inputValue('#about'), 'Tags & <b>signs</b>');
  assert.equal(await page.locator('#text ul li i u').count(), 1);
}, standalone);
test('restoring never replaces newer words, and refuses other files', async ({ page }) => {
  await seed(page, SAMPLE);
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-backup')]);
  const html = require('fs').readFileSync(await download.path(), 'utf8');
  const give = async (text) => {
    await page.evaluate(() => { document.getElementById('backup-result').textContent = ''; });
    await page.setInputFiles('#restore-file', { name: 'b.html', mimeType: 'text/html', buffer: Buffer.from(text) });
    await page.waitForFunction(() => { const t = document.getElementById('backup-result').textContent; return t && t !== 'Restoring'; });
    return page.textContent('#backup-result');
  };
  await page.click('#before'); await page.click('#notes button:has-text("Psalm 46")');
  await page.waitForSelector('#main:not([hidden])');
  await page.clock.setFixedTime(new Date(2027, 0, 1, 6, 41));
  await page.fill('#text', 'Newer words');
  await page.click('#done');
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  assert.equal(await give(html), 'Nothing to restore. 6 notes already here.');
  assert((await everything(page)).some((s) => s.text === 'Newer words'));
  const same = JSON.stringify(await everything(page));
  for (const bad of ['', 'hello', '<script type="application/json" id="consecration-notes">{"app":"consecration"}</script>'])
    assert.match(await give(bad), /not a Consecration backup/);
  assert.match(await give('<script type="application/json" id="consecration-notes">{"app":"consecration","version":2,"notes":[]}</script>'), /newer version/);
  assert.match(await give('<script type="application/json" id="consecration-notes">{"app":"consecration","version":1,"notes":[{"id":"../x"},{"id":"ok","date":"2026-13-40","text":"","about":"","kind":"","createdAt":1,"updatedAt":1}]}</script>'), /2 notes could not be read/);
  assert.equal(JSON.stringify(await everything(page)), same);
}, standalone);
test('on the phone, the backup goes to the share sheet', async ({ page }) => {
  await seed(page, SAMPLE);
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  await page.click('#save-backup');
  assert.equal(await info(page), ''); // cancelled, so not counted
  await page.evaluate(() => { window.cancel = false; });
  await page.click('#save-backup');
  await page.waitForFunction(() => document.getElementById('backup-info').textContent === 'Last saved 1 January 2027');
  assert.deepEqual(await page.evaluate(() => window.sharedFile), ['consecration-backup-2027-01-01.html', 'text/html']);
}, async (page) => {
  await standalone(page);
  await page.addInitScript(() => {
    window.cancel = true;
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => { if (window.cancel) throw new DOMException('', 'AbortError'); window.sharedFile = [files[0].name, files[0].type]; };
  });
});
test('five highlight colours, changed and removed', async ({ page, shot }) => {
  await page.fill('#about', 'Psalm 46');
  await page.click('#text');
  await page.evaluate(() => keyboard(true));
  for (const m of [1, 2, 3, 4, 5]) {
    await press(page, 'highlight', m); await page.keyboard.type('word' + m);
    await press(page, 'highlight', 0); await page.keyboard.type(' ');
  }
  const look = () => page.evaluate(async () => (await import('./format.js')).read(document.getElementById('text'))[0].runs.filter((r) => r.t.trim()).map((r) => [r.t, r.m ?? 0]));
  const want = [['word1', 1], ['word2', 2], ['word3', 3], ['word4', 4], ['word5', 5]];
  assert.deepEqual(await look(), want);
  await page.click('[data-tool=highlight]');
  await shot('marks');
  await page.keyboard.type('x'); // writing on puts the bar back
  assert(await page.isVisible('#styles') && await page.isHidden('#marks'));
  await page.keyboard.press('Backspace');
  await page.reload();
  await page.waitForSelector('#text');
  assert.deepEqual(await look(), want);
  // Words stay dark on every colour at night
  await page.click('#theme');
  const inks = await page.evaluate(() => [...document.querySelectorAll('#text span')].map((e) => getComputedStyle(e).color));
  assert.deepEqual([...new Set(inks)], ['rgb(33, 26, 31)']); assert.equal(inks.length, 5);
  await page.evaluate(() => keyboard(true));
  await page.dblclick('#text span:nth-of-type(2)'); await press(page, 'highlight', 4);
  await page.dblclick('#text span:nth-of-type(3)'); await press(page, 'highlight', 0);
  assert.deepEqual((await look()).map((r) => r[1]), [1, 4, 0, 4, 5]);
  await shot('marks-dark');
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-backup')]);
  const html = require('fs').readFileSync(await download.path(), 'utf8');
  for (const m of [1, 4, 5]) assert(html.includes(`<mark class="m${m}">`));
  await page.evaluate(() => new Promise((done) => { const r = indexedDB.deleteDatabase('consecration-notes'); r.onsuccess = done; }));
  await page.reload();
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  await page.setInputFiles('#restore-file', { name: 'b.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await page.waitForSelector('#notes button');
  await page.click('#notes button');
  await page.waitForSelector('#main:not([hidden])');
  assert.deepEqual((await look()).map((r) => r[1]), [1, 4, 0, 4, 5]);
}, fakeKeyboard);
test('share the app: the address only, then a copy when sharing is missing', async ({ page, shot }) => {
  await seed(page, SAMPLE);
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  const home = await page.evaluate(() => new URL('./', location.href).href);
  await page.evaluate(() => { navigator.share = async (data) => { window.sent = data; if (window.cancel) throw new DOMException('', 'AbortError'); }; });
  await page.click('#send-link');
  assert.deepEqual(await page.evaluate(() => window.sent), { title: await page.title(), url: home });
  await page.evaluate(() => { window.cancel = true; });
  await page.click('#send-link');
  assert.equal(await page.textContent('#share-result'), '');
  await page.locator('#share').scrollIntoViewIfNeeded();
  await shot('share');
  await page.evaluate(() => { navigator.share = undefined; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.copied = t; } } }); });
  await page.click('#send-link');
  await page.waitForFunction(() => document.getElementById('share-result').textContent === 'Link copied');
  assert.equal(await page.evaluate(() => window.copied), home);
  await page.fill('#search', 'quiet');
  await page.waitForSelector('#share', { state: 'hidden' });
}, standalone);
test('app colours: choose, remember, and keep any colour readable', async ({ page, shot }) => {
  await seed(page, SAMPLE);
  const band = () => page.evaluate(() => getComputedStyle(document.getElementById('top')).backgroundColor);
  assert.equal(await band(), 'rgb(74, 39, 64)');
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  await shot('colours');
  await page.click('[data-colour=Green]');
  assert.equal(await band(), 'rgb(36, 72, 58)');
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('edge-top')).backgroundColor), 'rgb(36, 72, 58)');
  assert.equal(await page.getAttribute('[data-colour=Green]', 'aria-pressed'), 'true');
  await shot('colours-green');
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await band(), 'rgb(36, 72, 58)');
  await page.click('#all');
  await page.waitForSelector('#past:not([hidden])');
  const ratio = () => page.evaluate(() => {
    const v = getComputedStyle(document.getElementById('top')).backgroundColor.match(/\d+/g).map((n) => n / 255).map((n) => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
    return 1.05 / (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] + 0.05);
  });
  for (const hex of ['#ffffff', '#ffe600', '#00ff88', '#ff9ec4', '#000000']) {
    await page.fill('#any', hex);
    assert(await ratio() >= 7, `${hex} ${await ratio()}`);
  }
  await page.fill('#any', '#ff9ec4');
  assert(await page.locator('#colours .chosen').count());
  await page.click('#theme');
  await shot('colours-any-dark');
  const chosen = await band();
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await band(), chosen);
}, standalone);
test('pasted web text becomes plain words', async ({ page }) => {
  await page.click('#text');
  await page.evaluate(() => {
    const data = new DataTransfer(); data.setData('text/html', '<h1><img src=x>Loud</h1>'); data.setData('text/plain', 'Loud\nQuiet');
    document.getElementById('text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  assert.equal(await page.locator('#text h1, #text img').count(), 0);
  assert.equal((await page.innerText('#text')).replace(/\n+/g, '|'), 'Loud|Quiet');
});
test('the top edge is solid plum and the date clears the clock area', async ({ page, shot }) => {
  for (const theme of ['light', 'dark']) {
    if (await page.getAttribute('html', 'data-theme') !== theme) await page.click('#theme');
    const m = await page.evaluate(() => {
      const edge = document.elementsFromPoint(innerWidth / 2, 4)[0], box = document.getElementById('edge-top').getBoundingClientRect();
      const c = (e) => getComputedStyle(e).backgroundColor;
      return { width: box.width - innerWidth, height: box.height, edge: c(document.getElementById('edge-top')), page: c(document.documentElement), date: document.getElementById('day-title').getBoundingClientRect().top, app: getComputedStyle(document.getElementById('app')).position, edgeId: edge.id };
    });
    assert.equal(m.width, 0); assert.equal(m.height, 59); assert.equal(m.app, 'absolute');
    assert.equal(m.edge, 'rgb(74, 39, 64)'); assert.equal(m.page, 'rgb(74, 39, 64)');
    assert(m.date >= 82, `date at ${m.date}`);
    await shot(`notch-${theme}`);
  }
}, async (page) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34 } });
});
test('a dream or vision is kept as its own kind', async ({ page }) => {
  await page.click('[data-kind="Dream or vision"]');
  await page.fill('#text', 'A wide field');
  await page.click('#done');
  assert.match(await page.textContent('#sessions .meta'), /^6:40/);
});
test('dark and light switch is remembered', async ({ page, shot }) => {
  await page.click('#theme');
  await page.fill('#about', 'Starting the year in quiet');
  await page.fill('#text', 'I kept coming back to one word: trust.');
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
  assert.equal(await page.getAttribute('#theme', 'aria-label'), 'Switch to light');
  await shot('dark');
});
test('a new day opens a new page', async ({ page }) => {
  await page.fill('#text', 'Friday words');
  await page.waitForTimeout(600);
  await page.clock.setFixedTime(new Date(2027, 0, 2, 6, 0));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.getElementById('day-title').textContent === 'Saturday, 2 January');
  assert.equal(await page.innerText('#text'), '');
});
test('warns when nothing can be saved', async ({ page, shot }) => {
  await page.fill('#text', 'Precious words');
  await page.waitForSelector('#copy:visible');
  assert.equal(await page.textContent('#status'), 'Not saved');
  assert.equal(await page.innerText('#text'), 'Precious words');
  await shot('not-saved');
}, (page) => page.addInitScript(() => {
  indexedDB.open = () => { throw new Error('blocked'); };
  Storage.prototype.setItem = () => { throw new Error('full'); };
}));
test('works with no internet', async ({ page, context }) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.fill('#text', 'Offline words');
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await page.innerText('#text'), 'Offline words');
});
test('a long note grows the page and nothing runs off a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.fill('#text', 'A line of words that goes on. '.repeat(300) + 'x'.repeat(200));
  const m = await page.evaluate(() => { const t = document.getElementById('text'); return [t.scrollHeight - t.clientHeight, document.getElementById('scroll').scrollWidth - innerWidth]; });
  assert(m[0] <= 1 && m[1] <= 0, `overflow ${m}`);
});

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: `${__dirname}/..`, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  let failed = 0;
  const go = async ({ name, run, setup }) => {
    const context = await browser.newContext(phone);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [], outside = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('request', (r) => r.url().startsWith(URL_) || outside.push(r.url()));
    const shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png` });
    try {
      await page.clock.setFixedTime(new Date(2027, 0, 1, 6, 40));
      if (setup) await setup(page);
      await page.goto(URL_);
      await page.waitForSelector('#text');
      await run({ page, context, shot });
      assert.deepEqual(errors, []);
      assert.deepEqual(outside, [], 'the app contacted another site');
      console.log('ok  ', name);
    } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message.slice(0, 600), errors); }
    await context.close();
  };
  // Eight at a time, then the speed test with the machine to itself.
  const timed = tests.filter((t) => t.name.includes('stays quick')), queue = tests.filter((t) => !timed.includes(t));
  await Promise.all(Array.from({ length: 8 }, async () => { while (queue.length) await go(queue.shift()); }));
  for (const t of timed) await go(t);
  await browser.close();
  server.kill();
  process.exit(failed ? 1 : 0);
})();
