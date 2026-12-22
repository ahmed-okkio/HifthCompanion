import { test, expect, type Page, type Request } from '@playwright/test';
import { asNewUser } from './e2eUser';

// 0015 wird — daily-screen E2E (O5–O7). Runs against the live app + the mock
// Supabase store, seeded through the test-only /api/test/tracker route (the same
// harness tracker.spec uses). Asserts OUTCOMES of completing a wird, not that a
// button rendered (AGENTS.md high-signal policy).

// F4: each test acts as its own user, with its own profile and ids, so parallel copies never collide.
let uid = '';
const wid = (id: string) => `${id}-${uid.slice(0, 8)}`;
test.beforeEach(async ({ context }) => { uid = await asNewUser(context, { profile: true }); });

// A no-entry 'pages' wird at rate 1 page/day over pages 1..end. Fresh cards read
// "start at page 1" and "<end> pages to go".
function seedWird(id: string, name: string, pageEnd: number) {
  const now = new Date().toISOString();
  return {
    id: wid(id),
    user_id: uid,
    name,
    scope_source: 'pages',
    page_start: 1,
    page_end: pageEnd,
    pages_per_period: 1,
    period_days: 1,
    cycle_seq: 1,
    cycle_page_start: 1,
    cycle_page_end: pageEnd,
    deleted_at: null,
    created_at: now,
  };
}

// O7: every test fails on a browser console error.
function guardConsole(page: Page) {
  page.on('console', (msg) => {
    // The e2e header on every request makes the font host refuse; real visitors don't send it.
    if (msg.type() === 'error' && !`${msg.text()} ${msg.location().url}`.includes('fonts.gstatic.com')) throw new Error(`console error: ${msg.text()}`);
  });
}

// A re-goto can briefly leave React's streamed Suspense payload in a hidden div#S:n
// beside the revealed copy; wait for the swap so strict locators see one element.
async function streamSettled(page: Page) {
  await expect(page.locator('div[hidden][id^="S:"]')).toHaveCount(0);
}

async function reset(page: Page, wirds: unknown[]) {
  await page.request.post('/api/test/tracker', { data: { reset: ['wird', 'wird_entry', 'user_hifth'], resetUser: uid } });
  await page.request.post('/api/test/tracker', { data: { seed: { wird: wirds } } });
}

// A server-action POST (not a mock client read, which also POSTs).
const isAction = (req: Request) => req.method() === 'POST' && 'next-action' in req.headers();

// An enabled Done disc = an outstanding wird's control (done cards are disabled).
const outstandingDone = (page: Page) =>
  page.locator('button[aria-label="Mark as read"]:not([disabled])');

test.describe('Wird daily screen', () => {
  test('O5: completing a wird advances the position and clears the card', async ({ page }) => {
    guardConsole(page);
    await reset(page, [seedWird('w-o5', 'Fajr wird', 10)]);

    await page.goto('/wird');
    // Hydrated + streamed in before Done: a tap racing the router mount was seen
    // to drop the Done action (optimistic UI only, no POST).
    await page.waitForLoadState('networkidle');
    await streamSettled(page);

    // Outstanding card: real values, not just a button.
    await expect(page.getByText('10 pages to go')).toBeVisible();
    // Opening reference for page 1 (a sūra name + ayah), the span after "Start at".
    const openingRef = (
      await page.getByText('Start at', { exact: true })
        .locator('xpath=following-sibling::span[1]')
        .innerText()
    ).trim();

    // Hold every server round-trip (the Done write + the refresh) so anything
    // shown below is known before Done, not fetched after it.
    // Released by flag, not unroute(): unrouting while a handler sleeps makes its
    // continue() fail and the request hang, stalling the queued Done action.
    let release!: () => void;
    const released = new Promise<void>((r) => { release = r; });
    await page.route('**/wird**', async (route) => {
      if (route.request().resourceType() === 'fetch') {
        await Promise.race([released, new Promise((r) => setTimeout(r, 8000))]);
      }
      await route.continue().catch(() => {});
    });

    // Complete it. The Done write is a server-action POST; keep its response
    // to await before re-reading the server below. Matched by the next-action
    // header: the e2e mock's client reads are POSTs too (/api/test/tracker).
    const written = page.waitForResponse((r) => isAction(r.request()), { timeout: 20000 });
    await outstandingDone(page).click();

    // Outcome, with the server still held: the card leaves → all-done screen,
    // and the "next begins at" line is already there (no wait on the refresh).
    await expect(page.getByRole('heading', { name: 'All done today' })).toBeVisible({ timeout: 5000 });
    const nextLine = page.getByTestId('next-refs').getByRole('listitem');
    await expect(nextLine).toBeVisible({ timeout: 3000 });
    // Position advanced (page 1 → page 2 = a different sūra), so it is NOT the
    // original opening ref.
    const nextText = (await nextLine.textContent())!;
    expect(nextText).not.toContain(openingRef);
    release();
    await written;

    // Entry persisted (not just optimistic UI): a fresh navigation still shows
    // done, driven by the server re-read of wird_entry.
    await page.goto('/wird');
    await streamSettled(page);
    await expect(page.getByRole('heading', { name: 'All done today' })).toBeVisible();
    await expect(page.getByText('10 pages to go')).toHaveCount(0);
    // The server's advanced position matches what was shown up front.
    await streamSettled(page);
    await expect(page.getByTestId('next-refs').getByRole('listitem')).toHaveText(nextText);
  });

  test('reader: a portion opened from its card is marked read on its last page', async ({ page }) => {
    guardConsole(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await reset(page, [{ ...seedWird('w-read', 'Fajr wird', 10), pages_per_period: 2 }]);
    await page.goto('/wird');
    await page.waitForLoadState('networkidle');
    await page.getByRole('link', { name: 'Open in Mushaf' }).click();
    await expect(page.getByText('Page 1 of 2')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark as read' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Next page' }).filter({ visible: true }).click();
    const written = page.waitForResponse((r) => isAction(r.request()), { timeout: 20000 });
    await page.getByRole('button', { name: 'Mark as read' }).filter({ visible: true }).click();
    const done = page.getByRole('link', { name: 'Done today' }).filter({ visible: true });
    await expect(done).toBeVisible();
    await written;
    await done.click();
    await expect(page.getByRole('heading', { name: 'All done today' })).toBeVisible();
  });

  test('O6: completing the LAST outstanding wird reaches the all-done screen', async ({ page }) => {
    guardConsole(page);
    await reset(page, [seedWird('w-a', 'Morning wird', 5), seedWird('w-b', 'Evening wird', 5)]);

    await page.goto('/wird');
    await streamSettled(page);
    // Two outstanding wirds → not all done yet.
    await expect(page.getByRole('heading', { name: 'All done today' })).toHaveCount(0);

    // Complete the first outstanding wird.
    await outstandingDone(page).first().click();
    // One remains → still not all done.
    await expect(outstandingDone(page)).toHaveCount(1, { timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'All done today' })).toHaveCount(0);

    // Complete the last one → the all-done screen appears.
    await outstandingDone(page).first().click();
    await expect(page.getByRole('heading', { name: 'All done today' })).toBeVisible({ timeout: 15000 });
  });

  test('exit: Done on a middle card slides only the next card in, the previous one stays put', async ({ page }) => {
    guardConsole(page);
    await reset(page, [seedWird('w-1', 'Wird A', 5), seedWird('w-2', 'Wird B', 6), seedWird('w-3', 'Wird C', 7), seedWird('w-4', 'Wird D', 8), seedWird('w-5', 'Wird E', 9)]); // over three: a carousel

    await page.goto('/wird');
    await streamSettled(page);
    // The card centred in the strip (scroll-clipped, so measured, not toBeInViewport).
    const centred = () => page.evaluate(() => {
      const slides = [...document.querySelectorAll('.wird-slide')];
      const box = slides[0].parentElement!.getBoundingClientRect();
      const mid = box.left + box.width / 2;
      // Settled, not mid smooth-scroll: the centred slide sits flush with the strip.
      const hit = slides.find((s) => { const r = s.getBoundingClientRect(); return r.left <= mid && r.right >= mid && Math.abs(r.left - box.left) <= 1; });
      return [...(hit?.querySelectorAll('span') ?? [])].map((x) => x.textContent).find((x) => /^\d+ pages to go$/.test(x ?? '')) ?? null;
    });
    // Strip order, as rendered (each card's distinct pages-to-go).
    await expect(outstandingDone(page)).toHaveCount(5);
    const order = await page.locator('.wird-slide').evaluateAll((slides) => slides.map((sl) =>
      [...sl.querySelectorAll('span')].map((x) => x.textContent).find((x) => /^\d+ pages to go$/.test(x ?? ''))));
    await page.getByRole('button', { name: 'Next wird' }).click();
    await expect.poll(centred).toBe(order[1]); // one card on, not past it

    // Watch the left card through the whole exit: it must never scroll back into view.
    await page.evaluate(() => {
      const scroller = document.querySelector('.wird-slide')!.parentElement!;
      const left = document.querySelectorAll('.wird-slide')[0];
      const w = window as unknown as { leftSeen: number };
      w.leftSeen = 0;
      const tick = () => {
        w.leftSeen = Math.max(w.leftSeen, left.getBoundingClientRect().right - scroller.getBoundingClientRect().left);
        if (left.isConnected) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await outstandingDone(page).nth(1).click();
    await expect(outstandingDone(page)).toHaveCount(4, { timeout: 15000 });
    await expect.poll(centred).toBe(order[2]); // the next card took its place
    expect(await page.evaluate(() => (window as unknown as { leftSeen: number }).leftSeen)).toBeLessThanOrEqual(1);
  });

  test('create: a start page midway shortens the first pass', async ({ page }) => {
    guardConsole(page);
    await reset(page, []); // empty state → the direct New wird button

    await page.goto('/wird');
    await streamSettled(page);
    await page.getByRole('button', { name: 'New wird' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New wird' });
    await dialog.getByLabel('Name').fill('Midway wird');
    // Pages 1..10, already through 1..4 → start at 5.
    await dialog.getByRole('spinbutton', { name: 'Last page' }).fill('10');
    await dialog.getByRole('button', { name: 'Already started? Set your page' }).click();
    await dialog.getByRole('spinbutton', { name: 'Start from page' }).fill('5');
    await dialog.getByRole('button', { name: 'Create' }).click();

    // Outcome, read back from the server: pages 5..10 remain, not the full 10.
    await page.goto('/wird');
    await streamSettled(page);
    await expect(page.getByText('6 pages to go')).toHaveCount(1);
    await expect(page.getByText('10 pages to go')).toHaveCount(0);
  });

  test('stale: done yesterday is simply due today; a missed day says "Waiting since yesterday"', async ({ page }) => {
    guardConsole(page);
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10); // UTC, like the app
    const entry = (wirdId: string, ago: number) => ({
      id: `e-${wid(wirdId)}`, wird_id: wid(wirdId), user_id: uid, entry_date: day(ago), cycle_seq: 1, page_start: 1, page_end: 1,
    });
    await reset(page, [seedWird('w-fresh', 'Fresh wird', 10), seedWird('w-missed', 'Missed wird', 10)]);
    await page.request.post('/api/test/tracker', { data: { seed: { wird_entry: [entry('w-fresh', 1), entry('w-missed', 2)] } } });

    await page.goto('/wird');
    await streamSettled(page);
    await expect(page.getByText('9 pages to go')).toHaveCount(2); // both entries counted
    await expect(page.getByText(/^Waiting/)).toHaveCount(1);
    await expect(page.getByText('Waiting since yesterday')).toHaveCount(1);
  });

  test('undo: marking the last wird read by mistake can be taken back', async ({ page }) => {
    guardConsole(page);
    await reset(page, [seedWird('w-undo', 'Undo wird', 10)]);

    await page.goto('/wird');
    await streamSettled(page);
    await outstandingDone(page).click();
    await expect(page.getByRole('heading', { name: 'All done today' })).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('10 pages to go')).toBeVisible();

    // The entry is gone on the server too, not just on screen.
    await page.waitForLoadState('networkidle');
    await page.reload();
    await streamSettled(page);
    await expect(outstandingDone(page)).toBeEnabled();
    await expect(page.getByText('10 pages to go')).toBeVisible();
  });

  test('create: New wird works again after a create, with a fresh form', async ({ page }) => {
    guardConsole(page);
    await reset(page, [seedWird('w-first', 'First wird', 10)]);

    await page.goto('/wird');
    await streamSettled(page);
    const dialog = page.getByRole('dialog', { name: 'New wird' });
    for (const name of ['Second wird', 'Third wird']) {
      await page.getByRole('button', { name: 'Manage' }).click();
      await page.getByRole('menuitem', { name: 'New wird' }).click();
      await expect(dialog.getByLabel('Name')).toHaveValue(''); // not the last create's name
      // The modal scrim covers the Manage button: a tap there hits the dialog, not the gear.
      const gear = await page.getByRole('button', { name: 'Manage' }).boundingBox();
      expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[role=dialog]'),
        [gear!.x + gear!.width / 2, gear!.y + gear!.height / 2])).toBe(true);
      await dialog.getByLabel('Name').fill(name);
      await dialog.getByRole('spinbutton', { name: 'Last page' }).fill('20');
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByText('20 pages to go')).toHaveCount(name === 'Second wird' ? 1 : 2);
    }
  });

  test('create: a wird over several surahs reads only their pages', async ({ page }) => {
    guardConsole(page);
    await reset(page, []);

    await page.goto('/wird');
    await streamSettled(page);
    await page.getByRole('button', { name: 'New wird' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New wird' });
    await dialog.getByLabel('Name').fill('Night surahs');
    await dialog.getByRole('button', { name: 'Surahs' }).click();
    const add = dialog.getByPlaceholder('Add a surah…');
    for (const q of ['114', '67', '1']) {
      await add.fill(q);
      await add.press('Enter');
    }
    // Remove one again: Al-Fatiha drops out of the wird.
    await dialog.getByRole('button', { name: /^Remove Al-Faatiha/ }).click();
    await dialog.getByRole('button', { name: 'Create' }).click();

    // Outcome, read back from the server: Al-Mulk (562–564) + An-Nas (604) = 4
    // pages, the 39 pages between them skipped; Manage names both surahs.
    await page.goto('/wird');
    await streamSettled(page);
    await expect(page.getByText('4 pages to go')).toHaveCount(1);
    await page.goto('/wird/manage');
    await expect(page.getByText(/Al-Mulk · An-Naas/)).toHaveCount(1);
  });

  test('create: a memorized wird can start midway, skipping gap pages', async ({ page }) => {
    guardConsole(page);
    await reset(page, []);
    // Memorized pages {1, 2, 3, 604}: al-Fatiha, al-Baqara 1–16, and the last page.
    await page.request.post('/api/test/tracker', {
      data: {
        seed: {
          user_hifth: [{
            user_id: uid,
            memorized_ranges: [
              { surah: 1, from: 1, to: 7 },
              { surah: 2, from: 1, to: 16 },
              { surah: 112, from: 1, to: 4 },
              { surah: 113, from: 1, to: 5 },
              { surah: 114, from: 1, to: 6 },
            ],
            weakest_surahs: [],
            onboarded_at: new Date().toISOString(),
          }],
        },
      },
    });

    await page.goto('/wird');
    await streamSettled(page);
    await page.getByRole('button', { name: 'New wird' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New wird' });
    await dialog.getByLabel('Name').fill('Memorized midway');
    await dialog.getByRole('button', { name: 'What I’ve memorized' }).click();
    // Already through pages 1–2 → start at 3. The stepper walks memorized pages
    // only: + from 3 jumps the gap to 604, − comes back to 3.
    await dialog.getByRole('button', { name: 'Already started? Set your page' }).click();
    const start = dialog.getByRole('spinbutton', { name: 'Start from page' });
    const stepper = dialog.locator('label').filter({ hasText: 'Start from page' });
    await start.fill('2');
    await stepper.getByRole('button', { name: 'Increase' }).click();
    await expect(start).toHaveValue('3');
    await stepper.getByRole('button', { name: 'Increase' }).click();
    await expect(start).toHaveValue('604');
    await expect(dialog.getByTestId('start-page-content')).toHaveText('Al-Ikhlaas 1–4 · Al-Falaq 1–5 · An-Naas 1–6');
    await stepper.getByRole('button', { name: 'Decrease' }).click();
    await expect(start).toHaveValue('3');
    await dialog.getByRole('button', { name: 'Create' }).click();

    // Outcome: pages 3 and 604 remain (gap 4..603 skipped), not all 4.
    await page.goto('/wird');
    await streamSettled(page);
    await expect(page.getByText('2 pages to go')).toHaveCount(1);
    await expect(page.getByText('4 pages to go')).toHaveCount(0);
  });

  test('heatmap: completing a wird fills today\'s cell on the manage screen', async ({ page }) => {
    guardConsole(page);
    // The manage screen pulls a Google-hosted Arabic font; the suite-wide x-e2e-test
    // header fails that cross-origin CORS preflight (harness artifact, not an app bug).
    await page.route('https://fonts.gstatic.com/**', (r) =>
      r.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*' } }));
    await reset(page, [seedWird('w-hm', 'Heatmap wird', 10)]);

    // UTC day, as the app stamps entries and keys the heatmap (a local date
    // disagrees for the first/last hours of the day off-UTC).
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayCell = page.locator(`[title="${todayIso}"]`);

    // Before: grid rendered, nothing done.
    await page.goto('/wird/manage');
    await page.getByRole('button', { name: 'Logged days' }).click(); // the grid lives under Logged days
    await expect(todayCell).toHaveCount(1);
    await expect(page.locator('[data-done]')).toHaveCount(0);

    await page.goto('/wird');
    await streamSettled(page);
    await outstandingDone(page).click();
    await expect(page.getByRole('heading', { name: 'All done today' })).toBeVisible({ timeout: 15000 });

    // After: exactly today's cell is filled, read back from the server.
    await page.goto('/wird/manage');
    await page.getByRole('button', { name: 'Logged days' }).click(); // the grid lives under Logged days
    await expect(todayCell).toHaveAttribute('data-done', 'true');
    await expect(page.locator('[data-done]')).toHaveCount(1);
  });

  test('fit: on a short screen the card shrinks, the page never scrolls, controls work', async ({ page }) => {
    guardConsole(page);
    await reset(page, [seedWird('w-fit', 'Short screen wird', 10)]);

    for (const [width, height] of [[375, 420], [640, 360]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/wird');
      await streamSettled(page);
      await expect(page.getByText('Short screen wird')).toBeVisible();
      // No page scroll: the document is exactly the viewport tall.
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
      // Both controls fully on screen, not clipped below the fold.
      await expect(outstandingDone(page)).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: 'Manage' })).toBeInViewport({ ratio: 1 });
    }

    // Android PWA after pull-to-refresh: dvh resolves taller than the visible
    // area. Simulate it; the screen must still fit, since it can't rely on dvh.
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto('/wird');
    await streamSettled(page);
    await page.addStyleTag({ content: '.min-h-dvh { min-height: calc(100dvh + 46px); }' });
    await expect(page.getByText('Short screen wird')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
    await expect(page.getByRole('button', { name: 'Manage' })).toBeInViewport({ ratio: 1 });

    // Outcome, not just presence: the options menu opens and Done completes.
    await page.getByRole('button', { name: 'Manage' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await outstandingDone(page).click();
    await expect(page.getByRole('heading', { name: 'All done today' })).toBeVisible({ timeout: 15000 });
  });
});

// 0016 daily reminder. The push itself needs a real push service, so these pin
// what the user controls: the saved time, the Off switch, and the one-time
// offer after the first wird.
test.describe('Wird reminder', () => {
  test('settings: the reminder time saves, survives a reload, and can be turned off', async ({ page }) => {
    guardConsole(page);
    // Not asked yet, not subscribed = push is off on this device. (Granting it
    // instead would make PushToggle quietly subscribe.)
    await page.addInitScript(() => {
      Object.defineProperty(Notification, 'permission', { get: () => 'default' });
      // serviceWorkers:'block' (F1) leaves .ready pending forever; stand in for a registered
      // SW with no push subscription, as before.
      Object.defineProperty(navigator.serviceWorker, 'ready', {
        get: () => Promise.resolve({ pushManager: { getSubscription: async () => null } }),
      });
      // ...which would also raise NotifyBanner; its ✕ falls back to the Google
      // Arabic font, and the x-e2e-test header fails that font's CORS preflight.
      localStorage.setItem('hifth:notifyDismissed', '1');
    });
    await reset(page, [seedWird('w-rem', 'Evening wird', 10)]);

    await page.goto('/settings');
    const select = page.getByLabel('Daily wird reminder');
    await expect(select).toHaveValue('18:00'); // the column default
    // Per-device warning, while the time stays editable.
    await expect(page.getByText("Notifications are off on this device, so it won't arrive here.")).toBeVisible();
    await expect(select).toBeEnabled();

    await select.selectOption('07:30');
    await expect(page.getByText('Saving…')).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel('Daily wird reminder')).toHaveValue('07:30');

    await page.getByLabel('Daily wird reminder').selectOption('');
    await expect(page.getByText('Saving…')).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel('Daily wird reminder')).toHaveValue('');
    // Off: nothing to warn about.
    await expect(page.getByText(/so it won't arrive here/)).toHaveCount(0);
  });

  test('settings: with no wirds the reminder is dimmed and says what to do', async ({ page }) => {
    guardConsole(page);
    await reset(page, []);
    await page.goto('/settings');
    await expect(page.getByLabel('Daily wird reminder')).toBeDisabled();
    await expect(page.getByText('Create a wird to use this.')).toBeVisible();
  });

  test('sheet: offered after the first wird; Not now turns the reminder off, once per device', async ({ page }) => {
    guardConsole(page);
    // Headless Chromium reports 'denied' and can't show the native prompt; stand
    // in for a browser that hasn't asked yet, which is when the sheet offers.
    await page.addInitScript(() => {
      Object.defineProperty(Notification, 'permission', { get: () => 'default' });
      // serviceWorkers:'block' (F1) leaves .ready pending forever; stand in for a registered
      // SW with no push subscription, as before.
      Object.defineProperty(navigator.serviceWorker, 'ready', {
        get: () => Promise.resolve({ pushManager: { getSubscription: async () => null } }),
      });
      // ...which would also raise NotifyBanner; its ✕ falls back to the Google
      // Arabic font, and the x-e2e-test header fails that font's CORS preflight.
      localStorage.setItem('hifth:notifyDismissed', '1');
    });
    await reset(page, []);
    await page.goto('/wird');
    await streamSettled(page);

    const create = async (name: string) => {
      const dialog = page.getByRole('dialog', { name: 'New wird' });
      await dialog.getByLabel('Name').fill(name);
      await dialog.getByRole('spinbutton', { name: 'Last page' }).fill('10');
      await dialog.getByRole('button', { name: 'Create' }).click();
    };
    await page.getByRole('button', { name: 'New wird' }).first().click();
    await create('First wird');

    const sheet = page.getByTestId('reminder-sheet');
    await expect(sheet.getByRole('heading', { name: 'Remind you each evening?' })).toBeVisible({ timeout: 15000 });
    // The time is a native time field; off-grid picks floor to the 15-minute slot.
    await expect(sheet.getByRole('button', { name: /^Remind me at 6:00\s?PM$/ })).toBeVisible();
    await sheet.getByLabel('Reminder time').fill('18:22');
    await expect(sheet.getByRole('button', { name: /^Remind me at 6:15\s?PM$/ })).toBeVisible();

    const saved = page.waitForResponse((r) => isAction(r.request()));
    await sheet.getByRole('button', { name: 'Not now' }).click();
    await expect(sheet).toHaveCount(0);
    await saved;

    // Outcome: the account reminder is off, not just the sheet closed.
    await page.goto('/settings');
    await expect(page.getByLabel('Daily wird reminder')).toHaveValue('');

    // Once per device: deleting back to zero and creating again doesn't re-ask.
    await reset(page, []);
    await page.goto('/wird');
    await streamSettled(page);
    await page.getByRole('button', { name: 'New wird' }).first().click();
    await create('Second first wird');
    await expect(page.getByText('10 pages to go')).toHaveCount(1);
    await expect(sheet).toHaveCount(0);
  });
});

// The pen editor: log more than planned, a forgotten past day, a read past the pass end.
test.describe('Wird pen editor', () => {
  const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10); // UTC, like the app

  async function openEditor(page: Page) {
    await page.goto('/wird');
    await page.waitForLoadState('networkidle');
    await streamSettled(page);
    await page.getByRole('button', { name: 'Edit portion' }).click();
    return page.getByTestId('portion-sheet');
  }

  test('read more: 4 pages instead of 1 moves the next portion to page 5, persisted', async ({ page }) => {
    guardConsole(page);
    await reset(page, [seedWird('w-more', 'More wird', 10)]);
    const sheet = await openEditor(page);
    for (let i = 0; i < 3; i++) await sheet.getByRole('button', { name: 'To: one page on' }).click();
    await expect(sheet.getByText('4 pages · 3 more than planned')).toBeVisible();
    const written = page.waitForResponse((r) => isAction(r.request()), { timeout: 20000 });
    await sheet.getByRole('button', { name: 'Save pages 1–4' }).click();

    // Optimistic: all done at once, next portion already at page 5 (Al-Baqara 25).
    await expect(page.getByRole('heading', { name: 'All done today' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('next-refs').getByRole('listitem')).toContainText('Al-Baqara 25');
    await written;

    await page.goto('/wird');
    await streamSettled(page);
    await expect(page.getByTestId('next-refs').getByRole('listitem')).toContainText('Al-Baqara 25');
  });

  // A wird last done `ago` days ago (page 1), so it waits `ago - 1` days.
  async function seedWaiting(page: Page, id: string, ago: number) {
    await reset(page, [seedWird(id, 'Back wird', 10)]);
    await page.request.post('/api/test/tracker', { data: { seed: { wird_entry: [
      { id: `e-${wid(id)}`, wird_id: wid(id), user_id: uid, entry_date: day(ago), cycle_seq: 1, page_start: 1, page_end: 1 },
    ] } } });
    await page.goto('/wird');
    await page.waitForLoadState('networkidle');
    await streamSettled(page);
  }

  test('Open in Mushaf takes you to the page today\'s portion starts on', async ({ page }) => {
    guardConsole(page);
    await seedWaiting(page, 'w-open', 1); // page 1 read yesterday → today starts on page 2
    await expect(page.getByText('Start at', { exact: true }).locator('xpath=following-sibling::span[1]')).toHaveText('Al-Baqara 1');
    await page.getByRole('link', { name: 'Open in Mushaf' }).click();
    await expect(page).toHaveURL(/\/reader\/2\?task=wird&id=w-open/, { timeout: 10000 });
  });

  test('I read it: each tap logs the oldest waiting day and slides in the next portion', async ({ page }) => {
    guardConsole(page);
    await seedWaiting(page, 'w-readit', 3); // waiting 2 days
    await expect(page.getByText('Waiting 2 days')).toBeVisible();
    const startRef = page.getByText('Start at', { exact: true }).locator('xpath=following-sibling::span[1]');

    await page.getByRole('button', { name: 'I read it' }).click();
    // Optimistic: one day fewer waiting, portion moved to page 3 (Al-Baqara 6).
    await expect(page.getByText('Waiting since yesterday')).toBeVisible();
    await expect(startRef).toHaveText('Al-Baqara 6');

    await page.getByRole('button', { name: 'I read it' }).click();
    await expect(page.getByText(/^Waiting/)).toHaveCount(0);
    await expect(startRef).toHaveText('Al-Baqara 17'); // page 4

    // Persisted, oldest day first: pages 2 and 3 on the two missed days.
    await page.goto('/wird');
    await streamSettled(page);
    await expect(page.getByText('7 pages to go')).toBeVisible();
    await expect(page.getByText(/^Waiting/)).toHaveCount(0);
  });

  test('Done while days wait logs today only; the other waiting days stay unlogged', async ({ page }) => {
    guardConsole(page);
    await page.route('https://fonts.gstatic.com/**', (r) =>
      r.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*' } }));
    await seedWaiting(page, 'w-skip', 4); // waiting 3 days
    await page.getByRole('button', { name: 'I read it' }).click();
    await expect(page.getByText('Waiting 2 days')).toBeVisible();
    const written = page.waitForResponse((r) => isAction(r.request()), { timeout: 20000 });
    await outstandingDone(page).click();
    await expect(page.getByRole('heading', { name: 'All done today' })).toBeVisible({ timeout: 5000 });
    await written;

    await page.goto('/wird/manage');
    await streamSettled(page);
    await page.getByRole('button', { name: /Logged days/ }).click();
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(3); // seed + 1 caught up + today
  });

  test('Manage: Add a day logs a past day; the pen on the card has no day choice', async ({ page }) => {
    guardConsole(page);
    // Manage pulls a Google-hosted Arabic font; stub its CORS preflight (harness artifact, see heatmap test).
    await page.route('https://fonts.gstatic.com/**', (r) =>
      r.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*' } }));
    await seedWaiting(page, 'w-add', 2); // waiting since yesterday
    await page.getByRole('button', { name: 'Edit portion' }).click();
    await expect(page.getByTestId('portion-sheet').getByRole('button', { name: 'Yesterday' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.goto('/wird/manage');
    await streamSettled(page);
    await page.getByRole('button', { name: /^More actions/ }).first().click(); // in the row's ⋯ menu
    await page.getByRole('menuitem', { name: 'Log a past day' }).click();
    const sheet = page.getByTestId('portion-sheet');
    await expect(sheet.getByRole('heading', { name: 'Log a past day' })).toBeVisible();
    const written = page.waitForResponse((r) => isAction(r.request()), { timeout: 20000 });
    await sheet.getByRole('button', { name: 'Save pages 2', exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await page.getByRole('button', { name: 'Logged days' }).click(); // the grid lives under Logged days
    await expect(page.locator(`[title="${day(1)}"]`)).toHaveAttribute('data-done', 'true');
    await written;

    await page.goto('/wird');
    await streamSettled(page);
    await expect(page.getByText(/^Waiting/)).toHaveCount(0);
  });

  test('past the pass end: the read spills into the next pass', async ({ page }) => {
    guardConsole(page);
    await reset(page, [seedWird('w-wrap', 'Wrap wird', 10)]);
    await page.request.post('/api/test/tracker', { data: { seed: { wird_entry: [
      { id: `e-${wid('w-wrap')}`, wird_id: wid('w-wrap'), user_id: uid, entry_date: day(1), cycle_seq: 1, page_start: 1, page_end: 8 },
    ] } } });
    const sheet = await openEditor(page);
    for (let i = 0; i < 3; i++) await sheet.getByRole('button', { name: 'To: one page on' }).click();
    await expect(sheet.getByText('4 pages · pass ends at p.10, 2 start the next pass')).toBeVisible();
    const written = page.waitForResponse((r) => isAction(r.request()), { timeout: 20000 });
    await sheet.getByRole('button', { name: 'Save pages 9–2' }).click();
    await expect(page.getByRole('heading', { name: 'All done today' })).toBeVisible({ timeout: 5000 });
    await written;

    // Next pass started: page 3 is next (Al-Baqara 6), 8 pages to go after tomorrow's view.
    await page.goto('/wird');
    await streamSettled(page);
    await expect(page.getByTestId('next-refs').getByRole('listitem')).toContainText('Al-Baqara 6');
  });
});
