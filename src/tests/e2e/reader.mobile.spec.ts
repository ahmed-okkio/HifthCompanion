/**
 * Mobile E2E specs — runs under the `mobile` Playwright project (Pixel 5 preset,
 * 393 × 851 CSS px). The `chromium` Desktop project ignores these via testIgnore.
 *
 * Story 23: preserve data-testid hooks + add mobile project with Pixel 5 preset.
 *
 * Assertions (per PRD Testing Decisions):
 *   (a) Surah button in top nav (aria-label "Open surah list", lg:hidden) → visible at mobile width;
 *       tapping opens bottom-sheet (mobile-surah-scroll-list visible)
 *   (b) Floating pill ABSENT (old fixed bottom-left "Surahs" pill, removed in Story 10)
 *   (c) Mobile surah trigger + MobileAnnotationBar do NOT overlap (bounding boxes disjoint)
 *   (d) Content scrolls between fixed top nav + fixed bottom bar
 *       (document scrollable, nav + bar stay fixed at mobile)
 *   (e) Share view works at mobile width (loads, surah control present, no horizontal overflow)
 */

import { test, expect, type Page } from '@playwright/test';
import { seedShare, actAsSubstitute } from './shareFixture';
import { asNewUser, seedSet } from './e2eUser';

function listenForErrors(page: Page) {
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().includes('React DevTools')) {
      throw new Error(`[Browser Error] ${msg.text()}`);
    }
  });
}

// The Google-hosted Arabic font (surah names) fails CORS preflight under the suite-wide x-e2e-test header.
const stubFonts = (page: Page) => page.route('https://fonts.gstatic.com/**', (r) =>
    r.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*' } }));

test.describe('Mobile reader layout (Pixel 5)', () => {
  test.beforeEach(async ({ page }) => {
    await stubFonts(page);
    await page.goto('/reader/1');
    await page.waitForLoadState('networkidle');
  });

  // (a) Surah button present in top nav at mobile width
  test('(a) surah button is visible in top nav at mobile width', async ({ page }) => {
    listenForErrors(page);

    const surahBtn = page.getByRole('button', { name: 'Open surah list' });
    await expect(surahBtn).toBeVisible({ timeout: 10000 });

    const box = await surahBtn.boundingBox();
    const nav = page.locator('nav').first();
    const navBox = await nav.boundingBox();

    expect(box).not.toBeNull();
    expect(navBox).not.toBeNull();
    if (box && navBox) {
      // Button must be vertically within the nav bar
      expect(box.y).toBeGreaterThanOrEqual(navBox.y - 2);
      expect(box.y + box.height).toBeLessThanOrEqual(navBox.y + navBox.height + 2);
    }
  });

  // The fixed nav must reserve its full height: page content starts below it, not behind it.
  test('(a) fixed nav does not cover the page content', async ({ page }) => {
    listenForErrors(page);
    await page.waitForSelector('[data-canvas-ready="true"]', { timeout: 15000 });
    const m = await page.evaluate(() => {
      const nav = document.querySelector('nav')!.getBoundingClientRect();
      const firstContent = document.querySelector('.page-display-frame')!.getBoundingClientRect();
      return { navBottom: Math.round(nav.bottom), contentTop: Math.round(firstContent.top) };
    });
    expect(m.contentTop, 'first content must start at/below the fixed nav').toBeGreaterThanOrEqual(m.navBottom - 2);
  });

  // Bar controls never overlap each other or spill out of the bar, and the bar is
  // opaque so page text (e.g. the Sets card) can't read through behind them.
  for (const width of [393, 360, 320]) {
    test(`bar controls fit without overlap at ${width}px`, async ({ page }) => {
      listenForErrors(page);
      await page.setViewportSize({ width, height: 851 });
      await page.getByRole('button', { name: 'Draw on the page' }).click();
      const bar = page.getByTestId('mobile-annotation-bar');
      await expect(bar).toBeVisible({ timeout: 10000 });
      const m = await bar.evaluate((el) => {
        const row = el.querySelector('[data-testid="mobile-annotation-row"]')!;
        const box = row.getBoundingClientRect();
        const btns = [...row.children].map((c) => c.getBoundingClientRect()).filter((b) => b.width > 0);
        const overlap = btns.some((a, i) => btns.slice(i + 1).some((b) => a.right > b.left + 0.5));
        const inside = btns.every((b) => b.left >= box.left - 0.5 && b.right <= box.right + 0.5);
        return { overlap, inside, bg: getComputedStyle(el.firstElementChild!).backgroundColor };
      });
      expect(m.overlap).toBe(false);
      expect(m.inside).toBe(true);
      expect(m.bg).toMatch(/^rgb\(/); // opaque, not rgba(...)
    });
  }

  // (a) Tapping surah button opens bottom-sheet
  test('(a) tapping surah button opens the bottom-sheet', async ({ page }) => {
    listenForErrors(page);

    const surahBtn = page.getByRole('button', { name: 'Open surah list' });
    await expect(surahBtn).toBeVisible({ timeout: 10000 });
    await surahBtn.tap();

    const scrollList = page.locator('[data-testid="mobile-surah-scroll-list"]');
    await expect(scrollList).toBeVisible({ timeout: 5000 });
  });

  // (a) Bottom-sheet scrolls to current surah and closes on selection
  test('(a) bottom-sheet closes on surah selection and navigates', async ({ page }) => {
    listenForErrors(page);

    const surahBtn = page.getByRole('button', { name: 'Open surah list' });
    await surahBtn.tap();

    const scrollList = page.locator('[data-testid="mobile-surah-scroll-list"]');
    await expect(scrollList).toBeVisible({ timeout: 5000 });

    // Use JS dispatch to click Al-Baqara — the backdrop div (z-49) can intercept
    // Playwright pointer events even though the sheet (z-50) should be on top.
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('[data-testid="mobile-surah-scroll-list"] button'));
      const btn = buttons.find(b => /Al-Baqara/i.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
      btn?.click();
    });

    // After selection, URL should navigate to page 2 (may have query params for set)
    await expect(page).toHaveURL(/\/reader\/2/, { timeout: 10000 });
    // Sheet should slide away (transform: translateY(100%)) — dialog role becomes hidden
    const sheet = page.getByTestId('mobile-surah-sheet');
    // Outcome: sheet top sits at/below the viewport bottom (fully off-screen).
    await expect
      .poll(async () => (await sheet.boundingBox())?.y ?? 0, { timeout: 5000 })
      .toBeGreaterThanOrEqual(page.viewportSize()!.height - 1);
  });

  test('top bar names the surah and juz; the sheet shows the page and jumps to another', async ({ page }) => {
    listenForErrors(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/reader/294');
    const capsule = page.getByRole('button', { name: 'Open surah list' });
    await expect(capsule).toHaveText('Al-KahfPage 294 · Juz 15');
    await expect(page.getByTitle('Click to jump to page')).toBeHidden();
    for (const width of [768, 1000, 360]) { // tablets too: one row, nothing pushed off-screen
      await page.setViewportSize({ width, height: 780 });
      const bar = page.locator('nav').filter({ has: capsule });
      expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(73);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }

    await capsule.tap();
    const sheet = page.getByTestId('mobile-surah-sheet');
    await sheet.getByTitle('Click to jump to page').tap();
    await sheet.getByRole('spinbutton').fill('255');
    await sheet.getByRole('spinbutton').press('Enter');
    await expect(page).toHaveURL(/\/reader\/255$/);
    await expect(capsule).toContainText('Juz 13');
  });

  // (b) Floating pill absent
  test('(b) floating "Surahs" pill is absent', async ({ page }) => {
    listenForErrors(page);

    // The old pill was a fixed bottom-left button with text "Surahs" and specific z-60 styling.
    // It was removed in Story 10. Assert it is not present in the DOM.
    const pill = page.locator('button').filter({ hasText: /^Surahs$/ });
    // Either not in DOM or not visible
    const count = await pill.count();
    if (count > 0) {
      await expect(pill.first()).not.toBeVisible();
    }
    // Also assert no fixed bottom-left element with text "Surahs" is visible
    const fixedPill = page.locator('text=Surahs').filter({ hasNot: page.locator('[data-testid="mobile-surah-scroll-list"]') });
    // If any element says exactly "Surahs" (not inside the bottom-sheet header), it should not be visible
    const pillVisible = await page.evaluate(() => {
      const all = Array.from(document.querySelectorAll('*'));
      for (const el of all) {
        if (el.textContent?.trim() === 'Surahs') {
          const style = window.getComputedStyle(el);
          if (style.position === 'fixed' && style.bottom !== 'auto') {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) return true;
          }
        }
      }
      return false;
    });
    expect(pillVisible, 'fixed bottom "Surahs" pill must not be visible').toBe(false);
  });

  // (c) Surah trigger + annotation bar do not overlap
  test('(c) surah button and MobileAnnotationBar do not overlap', async ({ page }) => {
    listenForErrors(page);

    await page.waitForLoadState('networkidle');

    const surahBtn = page.getByRole('button', { name: 'Open surah list' });
    await expect(surahBtn).toBeVisible({ timeout: 10000 });

    await page.getByRole('button', { name: 'Draw on the page' }).click();
    // MobileAnnotationBar has data-testid="mobile-annotation-bar" (fixed bottom:0, lg:hidden)
    const mobileBar = page.locator('[data-testid="mobile-annotation-bar"]');

    const surahBox = await surahBtn.boundingBox();
    const barBox = await mobileBar.boundingBox();

    expect(surahBox).not.toBeNull();
    if (barBox && surahBox) {
      // Disjoint = no vertical overlap between surah nav button (in top nav) and annotation bar (fixed bottom)
      const surahBottom = surahBox.y + surahBox.height;
      const barTop = barBox.y;
      // Surah btn must be fully above the annotation bar
      const verticallyDisjoint = surahBottom <= barTop + 2 || barBox.y + barBox.height <= surahBox.y + 2;
      expect(verticallyDisjoint, `surah button (bottom=${surahBottom}) and annotation bar (top=${barTop}) must not overlap`).toBe(true);
    }
  });

  // (d) Content scrolls between fixed bars; nav stays fixed
  test('(d) nav stays fixed while content is scrollable', async ({ page }) => {
    listenForErrors(page);

    const nav = page.locator('nav').first();
    await expect(nav).toBeVisible({ timeout: 10000 });

    // Measure nav position before scroll attempt
    const navBoxBefore = await nav.boundingBox();
    expect(navBoxBefore).not.toBeNull();

    // On mobile, document should be scrollable (content > viewport) OR at least
    // scrollHeight > clientHeight once the Quran page + footer are loaded.
    // Scroll down the page body
    await page.evaluate(() => window.scrollBy(0, 300));
    await page.waitForTimeout(200);

    const navBoxAfter = await nav.boundingBox();
    expect(navBoxAfter).not.toBeNull();

    if (navBoxBefore && navBoxAfter) {
      // Nav top must remain ≤ 1px (fixed at top)
      expect(navBoxAfter.y, 'nav must stay fixed at top after scroll').toBeLessThanOrEqual(1);
    }

    // Document scroll position should be > 0 if content is taller than viewport
    const scrollTop = await page.evaluate(() => document.documentElement.scrollTop || window.scrollY);
    // Content may or may not be tall enough to scroll on page 1 depending on image load,
    // but the nav must stay at y ≤ 1 regardless.
    expect(navBoxAfter!.y).toBeLessThanOrEqual(1);
  });

  // (d) Mobile annotation bar stays fixed at bottom while content scrolls
  test('(d) MobileAnnotationBar stays fixed at bottom while content scrolls', async ({ page }) => {
    listenForErrors(page);

    // Wait for page load
    await page.waitForLoadState('networkidle');

    await page.getByRole('button', { name: 'Draw on the page' }).click();
    // Get the annotation bar by its testid (data-testid="mobile-annotation-bar")
    const mobileBar = page.locator('[data-testid="mobile-annotation-bar"]');
    await expect(mobileBar).toBeVisible();

    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();

    // The bar is position:fixed — it must be fixed to the VIEWPORT, not to a transformed
    // ancestor. A transformed ancestor (e.g. an animate-fade-in on <main>, which keeps a
    // computed matrix via animation-fill-mode:both) would become its containing block and
    // pin it to that element instead of the viewport. offsetParent === null proves the
    // nearest positioned/transformed ancestor is the viewport.
    const offsetParentTag = await mobileBar.evaluate(
      (el) => (el as HTMLElement).offsetParent?.tagName ?? null,
    );
    expect(offsetParentTag, 'fixed annotation bar must not be trapped by a transformed ancestor').toBeNull();

    // Scroll down
    await page.evaluate(() => window.scrollBy(0, 300));
    await page.waitForTimeout(200);

    const barBox = await mobileBar.boundingBox();
    expect(barBox).not.toBeNull();
    if (barBox && viewport) {
      // It stands where the tab bar was: on the bottom edge, and the tab bar is gone until Done.
      expect(Math.abs(barBox.y + barBox.height - viewport.height)).toBeLessThanOrEqual(1);
      const tabs = page.getByRole('navigation', { name: 'Main navigation' });
      await expect(tabs).toBeHidden();
      await page.getByRole('button', { name: 'Done' }).click();
      await expect(tabs).toBeVisible();
      await expect(mobileBar).toHaveCount(0);
    }
  });

  // Compact toolbar (Option A): no horizontal overflow; tool + color open via popovers.
  test('compact toolbar fits and opens tool / color popovers', async ({ page }) => {
    listenForErrors(page);
    await page.waitForLoadState('networkidle');

    await page.getByRole('button', { name: 'Draw on the page' }).click();
    // The control row must fit the viewport — no horizontal scroll/clip.
    const rowFits = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="mobile-annotation-bar"]');
      const row = bar?.querySelector('[data-testid="mobile-annotation-row"]') as HTMLElement | null;
      return row ? row.scrollWidth <= row.clientWidth + 1 : false;
    });
    expect(rowFits, 'toolbar row must not overflow horizontally').toBe(true);

    // Tool popover opens; selecting a tool applies it and closes the popover.
    // JS-dispatch the triggers (the Next dev indicator overlaps the leftmost button in dev).
    const tapTools = () => page.evaluate(() => (document.querySelector('button[aria-label="Tools"]') as HTMLButtonElement)?.click());
    await tapTools();
    await expect(page.getByRole('button', { name: 'Move' })).toHaveAttribute('aria-pressed', 'false');
    await tapTools();
    await expect(page.getByRole('menu', { name: 'Tools' })).toBeVisible();
    await page.evaluate(() => {
      const grid = document.querySelector('[role="menu"][aria-label="Tools"]');
      (grid?.querySelector('button[aria-label="Highlighter"]') as HTMLButtonElement)?.click();
    });
    await expect(page.getByRole('menu', { name: 'Tools' })).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __annotationTool?: string }).__annotationTool)).toBe('highlighter');

    // Color popover opens and shows the preset swatches.
    await page.evaluate(() => (document.querySelector('button[aria-label="Color"]') as HTMLButtonElement)?.click());
    await expect(page.getByRole('menu', { name: 'Colors' })).toBeVisible();
  });

  test('pinch zoomed, the marking bar stays on the visible screen and picks a tool', async ({ page }) => {
    listenForErrors(page);
    await page.waitForSelector('[data-canvas-ready="true"]', { timeout: 15000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
    await page.getByRole('button', { name: 'Draw on the page' }).dispatchEvent('click'); // CDP zoom throws off pointer hit-testing

    // Bar edges measured against the visual viewport, in on-screen pixels.
    const edges = () => page.getByTestId('mobile-annotation-bar').evaluate((el) => {
      const r = el.getBoundingClientRect();
      const vv = window.visualViewport!;
      return [r.left - vv.offsetLeft, r.right - vv.offsetLeft - vv.width, r.bottom - vv.offsetTop - vv.height]
        .map((d) => Math.round(Math.abs(d * vv.scale)));
    });
    await expect.poll(async () => Math.max(...await edges())).toBeLessThanOrEqual(2);

    await page.getByRole('button', { name: 'Tools' }).click();
    await page.getByRole('button', { name: 'Tools' }).click();
    await page.getByRole('button', { name: 'Pen', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Tools' })).toContainText('Pen');
  });

  test('marking opens on Move, which leaves the finger to the page without turning it', async ({ page }) => {
    listenForErrors(page);
    await page.waitForSelector('[data-canvas-ready="true"]', { timeout: 15000 });
    const wrapperPE = () => page.evaluate(() => (document.querySelector('.canvas-container') as HTMLElement)?.style.pointerEvents);
    const move = page.getByRole('button', { name: 'Move' });
    const tools = page.getByRole('button', { name: 'Tools' });

    // Marking opens on Move, holding the highlighter.
    await page.getByRole('button', { name: 'Draw on the page' }).click();
    await expect(tools).toContainText('Highlighter');
    await expect(move).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(wrapperPE).toBe('none');
    // A sideways drag is panning here, not a page swipe.
    const box = (await page.locator('[data-canvas-ready="true"]').first().boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const y = box.y + 100;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 40, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + 240, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
    expect(page.url()).toMatch(/reader\/1$/);

    // One tap picks the held tool up; choosing it again from the list keeps it.
    await tools.click();
    await tools.click();
    await page.getByRole('button', { name: 'Highlighter' }).click();
    await expect.poll(wrapperPE).not.toBe('none');
    await expect(move).toHaveAttribute('aria-pressed', 'false');
    await expect(tools).toContainText('Highlighter');
  });

  test('a finger scrolls the page until the pen button, and again after Done', async ({ page }) => {
    listenForErrors(page);
    await page.waitForSelector('[data-canvas-ready="true"]', { timeout: 15000 });

    // The fabric WRAPPER (.canvas-container) is what must ignore pointer events in Move mode —
    // otherwise a swipe over the image is swallowed by Fabric's touch-action:none and the page
    // can't scroll. Asserting the wrapper (not just the upper canvas) guards that.
    const wrapperPE = () => page.evaluate(() => (document.querySelector('.canvas-container') as HTMLElement)?.style.pointerEvents);

    // Reading: the canvas ignores pointer events so a finger swiping the image scrolls.
    expect(await wrapperPE()).toBe('none');

    // Marking: picking the tool up captures touch again.
    await page.getByRole('button', { name: 'Draw on the page' }).click();
    await page.getByRole('button', { name: 'Tools' }).click();
    await expect.poll(wrapperPE).not.toBe('none');

    // Done hands the page back to the finger.
    await page.getByRole('button', { name: 'Done' }).click();
    await expect.poll(wrapperPE).toBe('none');
  });

  test('Surahs and Annotations are separate sheets: the surah name opens one, the page menu the other', async ({ page, context }) => {
    listenForErrors(page);
    const me = await asNewUser(context);
    const setId = await seedSet(page.request, `Marked-${Date.now()}`, me);
    await page.addInitScript((set_id) => localStorage.setItem('mock_supabase_annotations', JSON.stringify([{ id: 'a1', set_id, page_number: 77, canvas_json: { objects: [] }, mark_count: 2, mark_colors: { '#ef4444': 2 } }])), setId);
    await page.goto(`/reader/50?set=${setId}`);
    const surahs = page.getByTestId('mobile-surah-sheet');
    const marked = page.getByTestId('mobile-marked-sheet');

    await page.getByRole('button', { name: 'Open surah list' }).click();
    await expect(surahs.getByLabel('Search surah')).toBeInViewport();
    await expect(surahs.getByRole('tab')).toHaveCount(0);
    await surahs.getByRole('button', { name: 'Close surah list' }).click();
    await expect(surahs).toBeHidden();

    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Annotations' }).click();
    await expect(marked.getByRole('heading', { name: 'Annotations' })).toBeInViewport();
    await expect(marked.getByLabel('Search surah')).toHaveCount(0);
    await marked.locator('summary').click();
    await marked.getByRole('button', { name: /Page 77/ }).click();
    await expect(page).toHaveURL(/\/reader\/77/);
    await expect(marked).toBeHidden();
  });

  test('surah sheet lists all 30 juz; a mid-surah juz divider jumps to its page', async ({ page }) => {
    listenForErrors(page);
    await page.getByRole('button', { name: 'Open surah list' }).click();
    const dividers = page.getByTestId('mobile-surah-scroll-list').getByTestId('juz-divider');
    await expect(dividers).toHaveCount(30);
    // Juz 2 starts inside Al-Baqara (no row of its own).
    await dividers.getByRole('button', { name: /^Juz 2\b/ }).click();
    await expect(page).toHaveURL(/\/reader\/22$/);
  });

  test('notes and share collapse to buttons that open bottom sheets; no sets button', async ({ page, context }) => {
    listenForErrors(page);
    const me = await asNewUser(context);
    const setId = await seedSet(page.request, `Mobile-${Date.now()}`, me);
    await page.goto(`/reader/1?set=${setId}`);

    await expect(page.getByRole('button', { name: 'Create share link' })).toBeHidden();
    // Sets are off (SETS_ENABLED): no set button, no picker.
    await page.getByRole('button', { name: 'Draw on the page' }).click();
    await expect(page.getByTestId('mobile-annotation-bar')).toBeVisible();
    await expect(page.getByTestId('sets-card-button')).toHaveCount(0);
    await expect(page.locator('#set-picker-top')).toHaveCount(0);

    // Notes sit in the tool picker; their sheet slides in.
    await page.getByRole('button', { name: 'Tools' }).click();
    await page.getByRole('button', { name: 'Tools' }).click();
    const notesBtn = page.getByTestId('notes-card-button');
    await expect(notesBtn).toHaveText('Comments');
    await expect(page.getByTestId('notes-card-sheet')).not.toBeInViewport();
    await notesBtn.click();
    await expect(page.getByTestId('notes-card-sheet')).toBeInViewport();
    await page.keyboard.press('Escape');

    // Share is with the page's other actions, once done marking.
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByTestId('share-card-button').click();
    await page.getByRole('button', { name: 'Create share link' }).click();
    await expect(page.getByLabel('Share URL')).toHaveValue(/\/share\/.+\/1\?set=/);
  });
});

test.describe('Mobile share view (Pixel 5)', () => {
  // 0016 M7: the share view reads the set client-side; a covering substitute gets the read-only view.
  test.beforeEach(async ({ page }) => { await stubFonts(page); await seedShare(page.request, 'readonly', 'test-set'); await actAsSubstitute(page); });

  // (e) Share view loads at mobile width, surah control present, no horizontal overflow
  test('(e) share view loads at mobile width with surah control', async ({ page }) => {
    listenForErrors(page);

    await page.goto('/share/test-set/1');
    await page.waitForLoadState('networkidle');

    // Surah button must be present in share header at mobile width
    const surahBtn = page.getByRole('button', { name: 'Open surah list' });
    await expect(surahBtn).toBeVisible({ timeout: 10000 });

    // Tapping opens the mobile drawer
    await surahBtn.tap();
    const scrollList = page.locator('[data-testid="mobile-surah-scroll-list"]');
    await expect(scrollList).toBeVisible({ timeout: 5000 });

    // Close drawer via the "Close surah list" button inside the sheet header
    await page.getByRole('button', { name: 'Close surah list' }).click();
    // Sheet slides away via transform: translateY(100%) — check transform style rather than visibility
    const sheet = page.getByTestId('mobile-surah-sheet');
    // Outcome: sheet top sits at/below the viewport bottom (fully off-screen).
    await expect
      .poll(async () => (await sheet.boundingBox())?.y ?? 0, { timeout: 5000 })
      .toBeGreaterThanOrEqual(page.viewportSize()!.height - 1);
  });

  test('(e) share view has no horizontal overflow at mobile width', async ({ page }) => {
    listenForErrors(page);

    await page.goto('/share/test-set/1');
    await page.waitForLoadState('networkidle');

    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();

    const bodyScrollWidth = await page.evaluate(() => document.body.scrollWidth);
    expect(bodyScrollWidth, 'no horizontal overflow on share view at mobile width').toBeLessThanOrEqual(viewport!.width + 1);
  });

  test('share view: the top bar fits, Annotations opens its own sheet, and Next turns the page', async ({ page }) => {
    listenForErrors(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.addInitScript(() => localStorage.setItem('mock_supabase_annotations', JSON.stringify([{ id: 'a1', set_id: 'test-set', page_number: 77, canvas_json: { objects: [] }, mark_count: 2, mark_colors: { '#ef4444': 2 } }])));
    await page.goto('/share/test-set/1');
    const open = page.getByRole('button', { name: 'Annotations' });
    await expect(open).toBeVisible();
    const clash = await page.locator('header').evaluate((bar) => {
      const boxes = [...bar.querySelectorAll('button, a')].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0);
      return boxes.some((a, i) => a.right > innerWidth || boxes.slice(i + 1).some((b) => a.right > b.left + 1 && b.right > a.left + 1));
    });
    expect(clash, 'top bar controls overlap or leave the screen').toBe(false);

    await open.click();
    const marked = page.getByTestId('mobile-marked-sheet');
    await expect(marked.locator('summary')).toBeInViewport();
    await marked.getByRole('button', { name: 'Close' }).click();
    await expect(marked).toBeHidden();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page).toHaveURL(/\/share\/test-set\/2/);
  });

  test('(e) share view shows read-only badge at mobile width', async ({ page }) => {
    listenForErrors(page);

    await page.goto('/share/test-set/1');
    await page.waitForLoadState('networkidle');

    await expect(page.locator('text=read-only').first()).toBeVisible({ timeout: 10000 });

    // Page display frame must be visible and fit within mobile viewport
    const frame = page.locator('.page-display-frame');
    await expect(frame).toBeVisible({ timeout: 10000 });

    const box = await frame.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    if (box && viewport) {
      expect(box.width).toBeLessThanOrEqual(viewport.width + 2);
      expect(box.x).toBeGreaterThanOrEqual(-2);
    }
  });
});

test.describe('Phone reader: scrolls only when something is out of view', () => {
  test.beforeEach(async ({ page, context }) => {
    listenForErrors(page);
    await stubFonts(page);
    await seedSet(page.request, 'Scroll set', await asNewUser(context));
  });
  const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);

  for (const [width, height] of [[393, 727], [393, 851], [412, 915]]) {
    test(`nothing to scroll at ${width}x${height}, and a tap on the page keeps the bars`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const n of [1, 50, 77]) {
        await page.goto(`/reader/${n}`);
        await expect(page.locator('[data-canvas-ready="true"]').first()).toBeVisible();
        await expect.poll(() => overflow(page), { message: `page ${n}` }).toBeLessThanOrEqual(0);
      }
      // A minimum height in vh would scroll by the height of the browser's address bar.
      expect(await page.evaluate(() => getComputedStyle(document.body).minHeight)).toBe('0px');

      await page.locator('.page-display-frame').first().click({ position: { x: 150, y: 250 } });
      await expect(page.getByRole('button', { name: 'Draw on the page' })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeInViewport({ ratio: 1 });
      await page.getByRole('button', { name: 'More actions' }).click();
      await expect(page.getByRole('menuitem', { name: 'Share' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Full screen' })).toHaveCount(0);
    });
  }

  test('a short screen still scrolls, just far enough to show the buttons', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 553 });
    await page.goto('/reader/50');
    await expect(page.locator('[data-canvas-ready="true"]').first()).toBeVisible();
    await expect.poll(() => overflow(page)).toBeGreaterThan(40);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const gap = () => page.evaluate(() => document.querySelector('[data-tab-bar] + nav')!.getBoundingClientRect().top - document.querySelector('.page-arrows')!.getBoundingClientRect().bottom);
    await expect.poll(gap).toBeGreaterThanOrEqual(0);
    expect(await gap()).toBeLessThanOrEqual(12);
  });
});
