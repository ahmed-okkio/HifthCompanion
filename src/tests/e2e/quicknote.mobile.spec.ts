import { test, expect } from '@playwright/test';
import { seedSet } from './e2eUser';

test('phone: a mark offers a note without opening the keyboard', async ({ page }) => {
  page.on('console', msg => {
    // The x-e2e-test header fails CORS preflights on cross-origin fonts (see playwright.config).
    if (msg.type() === 'error' && !/fonts\.gstatic|net::ERR_FAILED/.test(msg.text())) throw new Error(msg.text());
  });
  const setId = await seedSet(page.request, 'E2E Quick Note Phone');
  await page.goto(`/reader/1?set=${setId}`);
  await expect(page.locator('[data-canvas-ready="true"]')).toBeVisible();
  await page.getByRole('button', { name: 'Draw on the page' }).click();
  await page.getByRole('button', { name: 'Tools' }).click(); // marking opens on Move; this picks up the highlighter
  const box = (await page.locator('.upper-canvas').boundingBox())!;
  const draw = async () => {
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3, { steps: 8 });
    await page.mouse.up();
  };
  await draw();

  const chip = page.getByTestId('quick-note-chip');
  await expect(chip).toBeVisible();
  await expect(page.getByTestId('quick-note')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/quick-note-chip.png' });
  // Against the mark, not across it.
  const strokeY = box.y + box.height * 0.3;
  const c = (await chip.boundingBox())!;
  expect(c.y + c.height).toBeLessThan(strokeY);
  expect(strokeY - (c.y + c.height)).toBeLessThan(60);
  // Undo stays reachable, and takes the offer away with the mark.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(chip).toBeHidden();
  await draw();
  await chip.click();
  const input = page.getByTestId('quick-note').locator('input');
  await expect(input).toBeFocused();
  // On top, not merely present: the header once covered it.
  expect(await input.evaluate(el => {
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
  })).toBe(true);
  await page.screenshot({ path: 'test-results/quick-note-open.png' });
  await input.fill('slow down here');
  await input.press('Enter');
  await expect(page.locator('[data-note-badge]')).toHaveCount(1);
});
