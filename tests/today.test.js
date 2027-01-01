// Drives the real app in a phone-sized browser. Set SHOTS=<folder> to keep screenshots.
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const assert = require('assert');
const PORT = 8123, URL_ = `http://localhost:${PORT}/`;
const shots = process.env.SHOTS;
const phone = { ...devices['iPhone 14'], defaultBrowserType: undefined };
const tests = [];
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
  assert.equal(await page.inputValue('#text'), 'Every word');
  assert.equal(await page.inputValue('#about'), 'Trust');
  assert.equal(await page.getAttribute('[data-kind=Prayer]', 'aria-pressed'), 'true');
});
test('dictated text that fires no event is still saved', async ({ page }) => {
  await page.evaluate(() => { document.getElementById('text').value = 'Spoken quietly'; });
  await page.waitForTimeout(1800);
  await page.reload();
  await page.waitForSelector('#text');
  assert.equal(await page.inputValue('#text'), 'Spoken quietly');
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
  assert.equal(await page.inputValue('#text'), ''); // finished sessions stay closed
  assert.equal(await page.locator('#sessions button').count(), 2);
  await page.click('#sessions button:first-child');
  assert.equal(await page.inputValue('#text'), 'Morning words');
  await page.fill('#text', 'Morning words, edited');
  await page.click('#sessions button'); // straight to the other one, no Done
  assert.match(await page.inputValue('#text'), /^Sat by/);
  await page.click('#sessions button');
  assert.equal(await page.inputValue('#text'), 'Morning words, edited');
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
  const end = await page.evaluate(() => document.getElementById('done').getBoundingClientRect().bottom + scrollY - innerHeight);
  assert(end <= 0, `Done is ${end}px below the screen`);
}, async (page) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
});
test('each kind is its own page with its own notes', async ({ page, shot }) => {
  const turn = (k) => page.click(`[data-kind="${k}"]`);
  const text = () => page.inputValue('#text');
  await page.locator('#text').pressSequentially('Meditation words');
  await turn('Prayer'); // at once, before the autosave delay
  assert.equal(await text(), '');
  assert.equal(await page.inputValue('#about'), '');
  assert.equal(await page.textContent('#about-label'), 'What is this prayer about?');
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
    old.value += ' late'; old.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(1300);
  assert.equal(await page.inputValue('#text'), '');
});
test('a note from the first version with no kind is still there', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('consecration.draft.old', JSON.stringify({ id: 'old', date: '2027-01-01', kind: '', about: 'Early', text: 'Early words', createdAt: 1, updatedAt: 2 })));
  await page.reload();
  await page.click('#sessions button');
  assert.equal(await page.inputValue('#text'), 'Early words');
});
test('the date stays in view while a long note scrolls', async ({ page, shot }) => {
  await page.fill('#text', 'A line of words that goes on. '.repeat(80));
  await page.evaluate(() => scrollTo(0, 700));
  await shot('scrolled');
  assert.equal(await page.evaluate(() => document.getElementById('top').getBoundingClientRect().top), 0);
}, (page) => page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true })));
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
  assert.equal(await page.inputValue('#text'), '');
});
test('warns when nothing can be saved', async ({ page, shot }) => {
  await page.fill('#text', 'Precious words');
  await page.waitForSelector('#copy:visible');
  assert.equal(await page.textContent('#status'), 'Not saved');
  assert.equal(await page.inputValue('#text'), 'Precious words');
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
  assert.equal(await page.inputValue('#text'), 'Offline words');
});
test('a long note grows the page and nothing runs off a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.fill('#text', 'A line of words that goes on. '.repeat(300) + 'x'.repeat(200));
  const m = await page.evaluate(() => { const t = document.getElementById('text'); return [t.scrollHeight - t.clientHeight, document.documentElement.scrollWidth - innerWidth]; });
  assert(m[0] <= 1 && m[1] <= 0, `overflow ${m}`);
});

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: `${__dirname}/..`, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  let failed = 0;
  await Promise.all(tests.map(async ({ name, run, setup }) => {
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
  }));
  await browser.close();
  server.kill();
  process.exit(failed ? 1 : 0);
})();
