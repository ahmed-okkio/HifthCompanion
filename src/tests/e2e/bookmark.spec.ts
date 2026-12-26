import { test, expect, type Page } from '@playwright/test';
import { asNewUser } from './e2eUser';
import { seedShare, ME } from './shareFixture';

function guardConsole(page: Page, allow?: RegExp) {
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !allow?.test(msg.text())) throw new Error(`console error: ${msg.text()}`);
  });
}
const toggle = (page: Page) => page.getByTestId('bookmark-toggle').filter({ visible: true });
const ribbon = (page: Page) => page.getByTestId('bookmark-ribbon');

/** The saved session opts out of double page; opt back in for the spread cases. */
const useSpread = (page: Page) => page.addInitScript(() => localStorage.setItem('reader-spread-mode', '1'));

/** Pages the account holds for this mushaf (server store, not this browser). */
async function savedPages(page: Page, userId: string, mushaf = 'own'): Promise<number[]> {
  const filters = [{ field: 'user_id', value: userId }, { field: 'mushaf', value: mushaf }];
  const r = await page.request.post('/api/test/tracker', { data: { query: { table: 'mushaf_bookmark', filters } } });
  return (await r.json()).data.map((x: { page: number }) => x.page);
}

test('a bookmark set on one device shows on another, which jumps to it', async ({ browser }) => {
  const laptop = await browser.newContext({ storageState: 'playwright/.auth/user.json' });
  const phone = await browser.newContext({ storageState: 'playwright/.auth/user.json', viewport: { width: 393, height: 851 } });
  const id = await asNewUser(laptop);
  await phone.addCookies([{ name: 'sb-auth-token', value: JSON.stringify({ sub: id }), domain: 'localhost', path: '/' }]);
  // The Google-hosted Arabic font fails CORS preflight under the suite-wide x-e2e-test header.
  for (const c of [laptop, phone]) await c.route('https://fonts.gstatic.com/**', (r) =>
    r.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*' } }));
  const a = await laptop.newPage();
  const b = await phone.newPage();
  guardConsole(a);
  guardConsole(b);

  await useSpread(a);
  // Desktop opens the 293-294 spread; its first page is bookmarked.
  await a.goto('/reader/293-294');
  await expect(toggle(a)).toHaveAttribute('aria-pressed', 'false');
  await toggle(a).click();
  await expect(toggle(a)).toHaveAttribute('aria-pressed', 'true');
  await expect(ribbon(a)).toHaveCount(0);
  await expect.poll(() => savedPages(a, id)).toEqual([293]);

  // Spread: the ribbon lies beside the fold, never across it, on the side of the bookmarked page.
  for (const [url, later] of [['/reader/11-12', true], ['/reader/401-402', false]] as const) {
    await a.goto(url);
    await a.waitForSelector('[data-canvas-ready="true"]');
    const r = (await ribbon(a).locator('span').boundingBox())!;
    const f = (await a.locator('[data-page-column] [dir="ltr"].overflow-hidden').boundingBox())!;
    const fold = f.x + f.width / 2;
    if (later) expect(r.x + r.width).toBeLessThan(fold - 2);
    else expect(r.x).toBeGreaterThan(fold + 2);
  }

  // Other device: the ribbon jumps there, and opening the mushaf lands there too.
  await b.goto('/reader/10');
  await ribbon(b).click();
  await expect(b).toHaveURL(/\/reader\/293$/);
  await expect(toggle(b)).toHaveAttribute('aria-pressed', 'true');
  await expect(ribbon(b)).toHaveCount(0);
  await b.goto('/reader');
  await expect(b).toHaveURL(/\/reader\/293$/);

  // Removed on the phone: gone on the laptop after a reload.
  await toggle(b).click();
  await expect(b.getByRole('status').filter({ hasText: 'Bookmark removed' })).toBeVisible();
  await expect.poll(() => savedPages(b, id)).toEqual([]);
  await a.reload();
  await expect(toggle(a)).toHaveAttribute('aria-pressed', 'false');
  await laptop.close();
  await phone.close();
});

test('moving the bookmark can be undone; the ribbon hangs from the page without covering it', async ({ page, context }) => {
  // Playwright's x-e2e-test header fails Google's font preflight once the page is Arabic.
  guardConsole(page, /fonts\.gstatic\.com|net::ERR_FAILED/);
  const id = await asNewUser(context);
  await page.goto('/reader/5');
  await toggle(page).click();
  await expect.poll(() => savedPages(page, id)).toEqual([5]);
  await page.goto('/reader/8');
  await expect(ribbon(page)).toBeVisible();
  await toggle(page).click();
  await expect(ribbon(page)).toHaveCount(0);
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(ribbon(page)).toHaveAccessibleName('Go to bookmark, page 5');
  await expect.poll(() => savedPages(page, id)).toEqual([5]);

  await page.waitForSelector('[data-canvas-ready="true"]');
  const m = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="bookmark-ribbon"]')!.getBoundingClientRect();
    const p = document.querySelector('.page-display-frame')!.getBoundingClientRect();
    return { gap: r.top - p.bottom, inside: p.right - r.right };
  });
  expect(Math.abs(m.gap)).toBeLessThan(1.5);
  const bottom = await ribbon(page).locator('span').evaluate(e => e.getBoundingClientRect().bottom);
  expect(bottom).toBeLessThanOrEqual(await page.evaluate(() => innerHeight)); // room for it below the page
  expect(Math.abs(m.inside)).toBeLessThan(1.5); // even page: its inside edge is the right
  // The printed page decides the side, so Arabic (RTL) must not move the ribbon.
  // Size and inset are shares of the page width, so the ribbon scales with the page.
  const shares = () => page.evaluate(() => {
    const p = document.querySelector('.page-display-frame')!.getBoundingClientRect();
    const r = document.querySelector('[data-testid="bookmark-ribbon"] span')!.getBoundingClientRect();
    return { inset: (p.right - r.right) / p.width, width: r.width / p.width };
  });
  const expectScaled = async () => {
    const { inset, width } = await shares();
    expect(inset).toBeCloseTo(0.035, 2);
    expect(width).toBeCloseTo(0.03, 2);
  };
  await expectScaled();
  await context.addCookies([{ name: 'locale', value: 'ar', domain: 'localhost', path: '/' }]);
  await page.reload();
  await page.waitForSelector('[data-canvas-ready="true"]');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expectScaled();
  await ribbon(page).click();
  await expect(page).toHaveURL(/\/reader\/5$/);
});

test('the ribbon appears with the page, not before it', async ({ page, context }) => {
  guardConsole(page, /fonts\.gstatic\.com|net::ERR_FAILED/);
  const id = await asNewUser(context);
  await page.goto('/reader/5');
  await toggle(page).click();
  await expect.poll(() => savedPages(page, id)).toEqual([5]);
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await page.route('**/quran-pages/040.png', async (route) => { await held; await route.continue(); });
  await page.goto('/reader/40', { waitUntil: 'domcontentloaded' });
  await expect(ribbon(page)).toBeAttached();
  await expect(ribbon(page)).toBeHidden();
  release();
  await expect(ribbon(page)).toBeVisible();
});

test('on a phone the ribbon stays clear of the buttons under the page', async ({ page, context }) => {
  guardConsole(page, /fonts\.gstatic\.com|net::ERR_FAILED/); // as above: the test header fails Google's font preflight
  const id = await asNewUser(context);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/reader/50');
  await toggle(page).click();
  await expect.poll(() => savedPages(page, id)).toEqual([50]);
  for (const [n, arrow] of [[60, 'Previous page'], [61, 'Next page']] as const) {
    await page.goto(`/reader/${n}`);
    await page.waitForSelector('[data-canvas-ready="true"]');
    const tap = (await ribbon(page).boundingBox())!;
    const row = (await page.getByRole('button', { name: arrow }).filter({ visible: true }).boundingBox())!;
    expect(tap.y + tap.height).toBeLessThanOrEqual(row.y);
  }
  await ribbon(page).click();
  await expect(page).toHaveURL(/\/reader\/50$/);
});

test('offline, a signed-in change is refused and rolled back', async ({ page, context }) => {
  guardConsole(page, /ERR_INTERNET_DISCONNECTED|Failed to load resource|Failed to fetch/);
  await asNewUser(context);
  await page.goto('/reader/5');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('hifth:bookmarkOwner'))).not.toBeNull();
  await context.setOffline(true);
  await toggle(page).click();
  await expect(page.getByText("You're offline. This change was not saved.")).toBeVisible();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  await context.setOffline(false);
});

test("a shared mushaf has its own bookmark, separate from the user's own", async ({ page }) => {
  guardConsole(page);
  await useSpread(page);
  const { id } = await seedShare(page.request, 'collaborator');
  await page.goto(`/share/${id}/7-8`);
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => savedPages(page, ME, id)).toEqual([7]);
  await page.goto(`/share/${id}`);
  await expect(page).toHaveURL(new RegExp(`/share/${id}/7-8$`));
  await page.goto('/reader/7-8');
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
});
