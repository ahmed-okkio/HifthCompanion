import { test, expect } from '@playwright/test';
import { asNewUser } from './e2eUser';

test('page jumper navigates to the typed page (not page 1)', async ({ page }) => {
  await page.goto('/reader/1');
  await expect(page.locator('.upper-canvas')).toBeVisible();
  // open the page jumper, type 5, Enter
  await page.locator('[title="Click to jump to page"]').click();
  await page.locator('input[type="number"]').fill('5');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/reader\/5(\?|$)/);
});

test('next button increments page', async ({ page }) => {
  await page.goto('/reader/3');
  await expect(page.locator('.upper-canvas')).toBeVisible();
  // The wide next-arrow hit zone runs under the surah panel; click its page-side edge.
  const next = page.locator('button[aria-label="Next page"]:visible');
  const nextBox = (await next.boundingBox())!;
  await next.click({ position: { x: nextBox.width - 10, y: nextBox.height / 2 } });
  await expect(page).toHaveURL(/\/reader\/4(\?|$)/);
});

test('mushaf page flip does not drive the top progress bar (skeleton covers it)', async ({ page }) => {
  page.on('console', (msg) => {
    if (msg.type() === 'error') throw new Error(`console error: ${msg.text()}`);
  });
  await page.goto('/reader/3');
  await expect(page.locator('.upper-canvas')).toBeVisible();
  // Hold the RSC response so a bar, if started, would still be showing.
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route(/\/reader\/4/, async (route) => {
    const h = route.request().headers();
    if (h['rsc'] && !h['next-router-prefetch']) await held;
    await route.continue();
  });
  const next = page.locator('button[aria-label="Next page"]:visible');
  const nextBox = (await next.boundingBox())!;
  await next.click({ position: { x: nextBox.width - 10, y: nextBox.height / 2 } });
  await page.waitForTimeout(300); // give a (wrong) bar time to appear
  await expect(page.locator('.top-progress')).not.toHaveClass(/top-progress--active/);
  release();
  await expect(page).toHaveURL(/\/reader\/4(\?|$)/);
});

test('desktop: double page is the default until the user picks single', async ({ page }) => {
  page.on('console', (msg) => {
    if (msg.type() === 'error') throw new Error(`console error: ${msg.text()}`);
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => { if (!sessionStorage.cleared) { localStorage.removeItem('reader-spread-mode'); sessionStorage.cleared = '1'; } });
  await page.goto('/reader/3');
  await expect(page).toHaveURL(/\/reader\/3-4(\?|$)/);
  await expect(page.locator('.upper-canvas')).toHaveCount(2);
  await page.getByTestId('spread-toggle').click();
  await expect(page).toHaveURL(/\/reader\/3(\?|$)/);
  await page.reload();
  await expect(page).toHaveURL(/\/reader\/3(\?|$)/);
  await expect(page.locator('.upper-canvas')).toHaveCount(1);
});

test('desktop: mobile surah burger button is hidden', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/reader/1');
  await expect(page.locator('[data-testid="surah-panel"]')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('button[aria-label^="Open surah list"]')).toBeHidden();
});

// Page-fit guard: the canvas must fill its frame (no "too small" gap) and the page must not
// clip, on every page regardless of that page image's intrinsic dimensions.
test('desktop: page fills its frame and the reader does not scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  for (const p of [1, 100, 300]) {
    await page.goto(`/reader/${p}`);
    await page.waitForSelector('[data-canvas-ready="true"]', { timeout: 15000 });
    const m = await page.evaluate(() => {
      const frame = document.querySelector('.page-display-frame') as HTMLElement | null;
      const canvas = (document.querySelector('canvas.lower-canvas') ?? document.querySelector('canvas')) as HTMLCanvasElement | null;
      const fr = frame?.getBoundingClientRect();
      const cr = canvas?.getBoundingClientRect();
      const se = document.scrollingElement;
      return {
        frameH: fr ? Math.round(fr.height) : 0,
        canvasH: cr ? Math.round(cr.height) : 0,
        canvasW: cr ? Math.round(cr.width) : 0,
        docOverflow: se ? se.scrollHeight - se.clientHeight : 0,
        vh: window.innerHeight,
      };
    });
    // Canvas fills the frame height (≤ frame border ~10px); page is a real size, not collapsed.
    expect(Math.abs(m.frameH - m.canvasH), `p${p} canvas should fill frame`).toBeLessThanOrEqual(10);
    expect(m.canvasW, `p${p} canvas not collapsed`).toBeGreaterThan(200);
    // Page fits the viewport height (no document scroll on the fixed desktop app-shell).
    expect(m.docOverflow, `p${p} desktop must not scroll`).toBeLessThanOrEqual(1);
    expect(m.canvasH, `p${p} page fits viewport height`).toBeLessThanOrEqual(m.vh);
  }
});

test('mobile: page is not clipped (frame wraps the full canvas)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const p of [1, 100, 300]) {
    await page.goto(`/reader/${p}`);
    await page.waitForSelector('[data-canvas-ready="true"]', { timeout: 15000 });
    const m = await page.evaluate(() => {
      const frame = document.querySelector('.page-display-frame') as HTMLElement | null;
      const canvas = (document.querySelector('canvas.lower-canvas') ?? document.querySelector('canvas')) as HTMLCanvasElement | null;
      const fr = frame?.getBoundingClientRect();
      const cr = canvas?.getBoundingClientRect();
      return {
        frameH: fr ? Math.round(fr.height) : 0,
        canvasH: cr ? Math.round(cr.height) : 0,
        canvasW: cr ? Math.round(cr.width) : 0,
      };
    });
    // Frame height tracks the canvas (no maxHeight cap clipping a tall mobile page).
    expect(Math.abs(m.frameH - m.canvasH), `p${p} frame must wrap canvas (no clip)`).toBeLessThanOrEqual(10);
    expect(m.canvasW, `p${p} canvas fills column width`).toBeGreaterThan(300);
  }
});

test("leaving while a turned page's image is still loading does not crash", async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  let release = () => {};
  const held = new Promise<void>(r => { release = r; });
  await page.route('**/quran-pages/100.png*', async route => { await held; await route.continue(); });

  await page.addInitScript(() => localStorage.setItem('reader-spread-mode', '0'));
  await page.goto('/reader/99');
  await page.waitForSelector('[data-canvas-ready="true"]');
  const next = page.locator('button[aria-label="Next page"]:visible');
  const nextBox = (await next.boundingBox())!;
  await next.click({ position: { x: nextBox.width - 10, y: nextBox.height / 2 } });
  await expect(page).toHaveURL(/\/reader\/100$/); // live canvas now waits for page 100
  await page.locator('a[href="/wird"]').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/wird$/);
  await expect(page.locator('canvas.upper-canvas')).toHaveCount(0);
  release();
  // Resolves after the abandoned canvas's own callback for the same image.
  await page.evaluate(async () => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = '/quran-pages/100.png';
    await img.decode();
    await new Promise(r => setTimeout(r, 100));
  });
  expect(errors).toEqual([]);
});

test('desktop keys: arrows turn the page, letters pick a tool, typing is left alone', async ({ page }) => {
  page.on('console', (msg) => { if (msg.type() === 'error') throw new Error(msg.text()); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/reader/5');
  const shown = page.locator('[title="Click to jump to page"]');
  await expect(shown).toHaveText('5');
  await page.waitForLoadState('networkidle');
  await page.keyboard.press('ArrowLeft');
  await expect(shown).toHaveText('6');
  await page.keyboard.press('ArrowRight');
  await expect(shown).toHaveText('5');
  await page.keyboard.press('h');
  await expect(page.locator('aside button[title^="Highlighter"]')).toHaveClass(/bg-accent-muted/);
  await shown.click();
  await page.keyboard.press('p');
  await expect(page.locator('aside button[title^="Highlighter"]')).toHaveClass(/bg-accent-muted/);
});

test('test yourself: the page is covered, opens line by line, and the result reaches Progress', async ({ page }) => {
  page.on('console', (msg) => { if (msg.type() === 'error' && !`${msg.text()} ${msg.location().url}`.includes('fonts.gstatic.com')) throw new Error(msg.text()); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/reader/603');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Test yourself' }).click();
  const covered = page.locator('[data-covered]');
  await expect(covered).toHaveCount(14); // the first line is the cue
  await page.getByRole('button', { name: /Show the next line/ }).click();
  await expect(covered).toHaveCount(13);
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(covered).toHaveCount(0);
  await page.getByRole('button', { name: 'I knew it' }).click();
  await expect(page.getByText('Saved to Progress').filter({ visible: true })).toHaveCount(1);
  await expect(page).toHaveURL(/\/reader\/604\?recall=1/); // straight on to the next page, covered
  await expect(covered).toHaveCount(14);
  // What the map reads: page 603, rated well, today.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('hifth:self-tests')!));
  expect(saved['603'].rating).toBe('positive');
  await page.getByRole('button', { name: 'Stop testing' }).click();
  await expect(page.getByTestId('recall')).toHaveCount(0);
});

test('a test over chosen pages visits only those and ends with the result', async ({ page }) => {
  page.on('console', (msg) => { if (msg.type() === 'error' && !`${msg.text()} ${msg.location().url}`.includes('fonts.gstatic.com')) throw new Error(msg.text()); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/reader/562?recall=562,582');
  const bar = page.getByTestId('recall-bar').filter({ visible: true });
  await expect(bar).toContainText('1 of 2');
  await bar.getByRole('button', { name: 'Show all' }).click();
  await bar.getByRole('button', { name: 'Needs work' }).click();
  await expect(bar).toContainText('Page 582');
  await bar.getByRole('button', { name: 'Show all' }).click();
  await bar.getByRole('button', { name: 'I knew it' }).click();
  await expect(bar).toContainText('2 pages tested');
  await expect(bar).toContainText('1 known · work on page 562');
  await bar.getByRole('button', { name: 'Repeat 1 page' }).click();
  await expect(bar).toContainText('Page 562');
});

test('word meanings open beside the page and follow it; the opening pages have none', async ({ page }) => {
  page.on('console', (msg) => {
    if (msg.type() === 'error') throw new Error(`console error: ${msg.text()}`);
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/reader/603');
  await expect(page.locator('.upper-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Word meanings', exact: true }).locator('visible=true').click();
  const list = page.getByRole('list', { name: 'Word meanings' }).locator('visible=true');
  const cards = list.getByRole('listitem');
  const picture = () => cards.first().locator('span').evaluate((el) => getComputedStyle(el).backgroundImage);
  await expect(cards.first()).toBeVisible();
  expect(await picture()).toContain('/meanings/603.webp');
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/\/reader\/604(\?|$)/);
  await expect.poll(picture).toContain('/meanings/604.webp');
  await page.goto('/reader/1');
  await expect(page.locator('.upper-canvas')).toBeVisible();
  await expect(page.getByRole('button', { name: /meanings/i }).locator('visible=true')).toHaveCount(0);
});

test('Progress shows the annotations on each page and offers the most annotated one first', async ({ page, context }) => {
  page.on('console', (msg) => { if (msg.type() === 'error' && !`${msg.text()} ${msg.location().url}`.includes('fonts.gstatic.com')) throw new Error(msg.text()); });
  const uid = await asNewUser(context);
  const set = `set-${uid}`, now = new Date().toISOString();
  await page.request.post('/api/test/tracker', { data: { seed: {
    user_hifth: [{ user_id: uid, memorized_ranges: [{ surah: 67, from: 1, to: 30 }, { surah: 78, from: 1, to: 40 }], weakest_surahs: [], onboarded_at: now, updated_at: now }],
    annotation_sets: [{ id: set, user_id: uid, name: 'My Mushaf', is_default: true, created_at: now }],
  } } });
  await page.addInitScript(([key, id]) => localStorage.setItem(key, JSON.stringify(
    [[562, 2], [582, 8]].map(([page_number, mark_count]) => ({ id: `${id}-${page_number}`, set_id: id, page_number, mark_count, canvas_json: { objects: [] } })))), ['mock_supabase_annotations', set]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/progress');
  const rows = page.getByRole('listitem').filter({ has: page.locator('a[href*="recall="]') }).filter({ visible: true });
  await expect(rows.nth(0)).toContainText('An-Naba');
  await expect(rows.nth(0)).toContainText('8 annotations');
  await expect(rows.nth(1)).toContainText('2 annotations');
  await expect(rows.nth(2)).toContainText('No annotations');
  // The unread line leads to a covered test of those pages.
  await page.getByRole('link', { name: 'Test the ones left longest' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/reader\/562\?recall=562,/);
});
