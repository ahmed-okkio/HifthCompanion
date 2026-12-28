import { test, expect, type Browser } from '@playwright/test';
import { asNewUser } from './e2eUser';


// Tracker — teacher create + open flow against the mock Supabase client.
// One authenticated mock user (teacher of the circles they create).
test.describe('Progression Tracker (Authenticated)', () => {
  test.beforeEach(async ({ context }) => {
    await context.setExtraHTTPHeaders({ 'x-e2e-test': 'true' });
    // A fresh teacher (F4) has no circles, so /tracker shows the empty state (it redirects to the
    // first circle otherwise) and nothing a parallel test creates or resets can show up here.
    await asNewUser(context);
  });

  test('create a circle and open its teacher view', async ({ page }) => {
    // Fail on any browser console error (AGENTS.md strict error policy).
    page.on('console', (msg) => {
      if (msg.type() === 'error') throw new Error(`console error: ${msg.text()}`);
    });

    await page.goto('/tracker');
    // No circles yet → empty state; create one via the rail "+".
    await expect(page.getByText('No circles yet')).toBeVisible();

    const name = `Fajr Circle ${Date.now()}`;
    await page.getByRole('button', { name: 'Create Hifth Circle' }).click();
    await page.getByPlaceholder('Name your Hifth Circle…').fill(name);
    await page.getByRole('button', { name: 'Create', exact: true }).click();

    // Creating switches straight into the new circle's teacher view.
    await expect(page).toHaveURL(/\/tracker\/[^/]+$/);
    await expect(page.getByText('Invite link', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.getByText('No students yet')).toBeVisible();
  });

  test('phone: the circle gear renames the circle, then deletes it', async ({ page }) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') throw new Error(`console error: ${msg.text()}`);
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/tracker');
    const stamp = Date.now();
    await page.getByRole('button', { name: 'Create Hifth Circle' }).click();
    await page.getByPlaceholder('Name your Hifth Circle…').fill(`Old ${stamp}`);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page).toHaveURL(/\/tracker\/[^/]+$/);

    await page.getByRole('button', { name: 'Circle settings' }).click();
    await page.getByRole('menuitem', { name: 'Rename circle' }).click();
    const dialog = page.getByRole('dialog', { name: 'Rename circle' });
    await expect(dialog.getByRole('textbox')).toHaveValue(`Old ${stamp}`);
    await dialog.getByRole('textbox').fill(`New ${stamp}`);
    await dialog.getByRole('button', { name: 'Save' }).click();
    const renamed = page.getByRole('button', { name: `New ${stamp}` });
    await expect(renamed).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.reload(); // saved, not just shown
    await expect(renamed).toBeVisible();

    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Circle settings' }).click();
    await page.getByRole('menuitem', { name: 'Delete circle' }).click();
    await expect(page.getByText('No circles yet')).toBeVisible();
    await expect(renamed).toHaveCount(0);
  });

  test('programmatic navigation (circle rail router.push) drives the top progress bar', async ({ page }) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') throw new Error(`console error: ${msg.text()}`);
    });

    await page.goto('/tracker');
    const create = async (name: string) => {
      // F4: from circle A the URL already matches /tracker/<id>; wait for the NEW circle's push.
      const before = page.url();
      await page.getByRole('button', { name: 'Create Hifth Circle' }).click();
      await page.getByPlaceholder('Name your Hifth Circle…').fill(name);
      // The circle page has its own (disabled) "Create" button; target the dialog's.
      await page.getByRole('button', { name: 'Create', exact: true }).and(page.locator(':enabled')).click();
      await expect(page).not.toHaveURL(before, { timeout: 15000 });
      await expect(page).toHaveURL(/\/tracker\/[^/]+$/);
    };
    const stamp = Date.now();
    await create(`Rail A ${stamp}`);
    const urlA = page.url();
    await create(`Rail B ${stamp}`);

    // Circles share one static shell route (PRD 0016 M6), so a revisited circle comes from the
    // router cache without a server round-trip. Reload for a cold router cache, then hold the
    // RSC navigation response so the slow-server window is observable.
    await page.reload();
    await expect(page.getByRole('button', { name: new RegExp(`^Rail A ${stamp}`) })).toBeVisible();
    let release!: () => void;
    let heldHit = false;
    const held = new Promise<void>((r) => { release = r; });
    await page.route(/\/tracker\//, async (route) => {
      const h = route.request().headers();
      if (h['rsc'] && !h['next-router-prefetch']) { heldHit = true; await held; }
      await route.continue();
    });

    const bar = page.locator('.top-progress');
    await page.getByRole('button', { name: new RegExp(`^Rail A ${stamp}`) }).click();
    await expect(bar).toHaveClass(/top-progress--active/);
    expect(heldHit).toBe(true);
    release();
    await expect(page).toHaveURL(urlA);
    await expect(bar).not.toHaveClass(/top-progress--active/);
  });

  test('an offline write shows the offline error and is not applied (E10)', async ({ page, context }) => {
    page.on('console', (msg) => {
      // Offline network failures and ActionButton's own log of the refusal are expected; anything else fails the test.
      if (msg.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to load resource|Failed to fetch|You're offline/.test(msg.text())) {
        throw new Error(`console error: ${msg.text()}`);
      }
    });
    await page.goto('/tracker');
    await page.getByRole('button', { name: 'Create Hifth Circle' }).click();
    await page.getByPlaceholder('Name your Hifth Circle…').fill(`Offline ${Date.now()}`);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page).toHaveURL(/\/tracker\/[^/]+$/);
    await page.locator('button[aria-expanded]').filter({ hasText: 'Invite' }).first().click();
    const link = page.getByText(/\/tracker\/join\//);
    await expect(link).toBeVisible();
    const before = await link.textContent();

    await context.setOffline(true);
    await page.getByRole('button', { name: 'Rotate code' }).click();
    await expect(page.getByText("You're offline. This change was not saved.")).toBeVisible();
    await expect(link).toHaveText(before!);
    await context.setOffline(false);
  });

  test('language switcher flips to Arabic + RTL', async ({ page }) => {
    await page.goto('/tracker');
    // The switcher now lives inside the account menu dropdown — open it first.
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByLabel('Language').selectOption('ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  });
});

// Two-actor flow — teacher (default mock identity) + a distinct student identity.
// Each Playwright context carries its own sb-auth-token {"sub": uuid}; the mock
// server client resolves the acting user from it, so one process serves both roles.
// NOTE: the mock does NOT enforce RLS — it only exercises the *UI flow* driven by
// real membership.status data (pending→accept→active). Security/consent isolation
// (C2, S1–S6, G4) are RLS guarantees and are NOT covered here — DB-only.
// Fresh identities per run (F4): parallel copies never share a teacher, student or circle.
async function makeActor(browser: Browser) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-e2e-test': 'true' } });
  return { ctx, id: await asNewUser(ctx) };
}

test.describe('Progression Tracker (Two-actor)', () => {
  test('consent gate + open submission: join → accept → active roster → student logs', async ({ browser }) => {
    const { ctx: teacherCtx, id: TEACHER_ID } = await makeActor(browser);
    const { ctx: studentCtx, id: STUDENT_ID } = await makeActor(browser);

    // 1) Teacher creates a circle and opens its teacher view.
    const teacher = await teacherCtx.newPage();
    await teacher.goto('/tracker');
    const name = `Two Actor ${Date.now()}`;
    await teacher.getByRole('button', { name: 'Create Hifth Circle' }).click();
    await teacher.getByPlaceholder('Name your Hifth Circle…').fill(name);
    await teacher.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(teacher).toHaveURL(/\/tracker\/[^/]+$/);
    const circleId = teacher.url().split('/').pop()!;
    await expect(teacher.getByText('Invite link', { exact: true })).toBeVisible();
    await expect(teacher.getByText('No students yet')).toBeVisible(); // C1: empty roster
    // The invite <code> shows the full join URL; the code is its last segment.
    const inviteCode = (await teacher.locator('code').first().innerText()).trim().split('/').pop()!;
    expect(inviteCode.length).toBeGreaterThan(0);

    // 2) Student opens the invite link → joins as pending and lands on the ACCEPT
    //    screen (C3/C4): visiting the link does NOT silently create an active membership.
    const student = await studentCtx.newPage();
    await student.goto(`/tracker/join/${inviteCode}`);
    await expect(student).toHaveURL(new RegExp(`/tracker/${circleId}$`));
    // Accept screen names the join + the teacher's mushaf visibility.
    await expect(student.getByText('Join this Hifth Circle')).toBeVisible();
    await expect(student.getByRole('button', { name: 'Accept & join' })).toBeVisible();

    // 3) Accepting flips the membership to active → student self-service view.
    await student.getByRole('button', { name: 'Accept & join' }).click();
    await student.getByRole('tab', { name: 'Log' }).click();
    await expect(student.getByRole('button', { name: 'Log today' })).toBeVisible();
    // The active tab's 2px underline is painted, not clipped by the strip's overflow.
    const underline = await student.getByRole('tab', { name: 'Log' }).evaluate((tab) => {
      const r = tab.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 1);
      return { hitsTab: hit === tab || tab.contains(hit), width: getComputedStyle(tab).borderBottomWidth };
    });
    expect(underline).toEqual({ hitsTab: true, width: '2px' });

    // Smallest phone width: the tab rail overflows, so the clipped end shows a chevron that
    // scrolls the off-screen tabs (Members) into view.
    const desktopSize = student.viewportSize()!;
    await student.setViewportSize({ width: 320, height: 640 });
    const members = student.getByRole('tab', { name: 'Members' });
    await expect(members).not.toBeInViewport({ ratio: 1 });
    // Each tap pages ~70% of the rail; at the end the chevron goes away.
    const endChevron = student.getByTestId('tabs-scroll-end');
    await expect(async () => {
      if (await endChevron.isVisible()) await endChevron.click();
      await expect(endChevron).toBeHidden({ timeout: 1000 });
    }).toPass();
    await expect(members).toBeInViewport({ ratio: 0.99 }); // chevron hides within 1px of the end
    await expect(student.getByTestId('tabs-scroll-start')).toBeVisible();
    await members.click();
    await expect(members).toHaveAttribute('aria-selected', 'true');
    await student.setViewportSize(desktopSize);
    await student.getByRole('tab', { name: 'Log' }).click();

    // 4) After accept, the student appears ACTIVE in the teacher roster (C5) and is
    //    clickable into their profile.
    await teacher.goto(`/tracker/${circleId}`);
    const roster = teacher.getByRole('link', { name: new RegExp(STUDENT_ID.slice(0, 6)) });
    await expect(roster.first()).toBeVisible();
    await roster.first().click();
    await expect(teacher).toHaveURL(new RegExp(`/student/[^/]+$`));
    await teacher.getByRole('tab', { name: 'Homework' }).click();
    await expect(teacher.getByRole('button', { name: 'Assign homework' })).toBeVisible();

    // 5) Open self-submission (F1): student logs with a fixed type, no prescription.
    await student.getByRole('button', { name: 'Log today' }).click();
    // The picker defaults to all of Al-Faatiha; Add it as the log's one entry.
    await student.getByRole('button', { name: 'Add another portion' }).click();
    await student.getByRole('button', { name: 'Save', exact: true }).click();
    // The new log row reads "Memorization · Al-Faatiha" (the bare word also appears in the
    // type <option>, so match the row's surah suffix to disambiguate).
    await expect(student.getByText(/Memorization\s*·\s*Al-Faatiha/).first()).toBeVisible();

    // 6) Teacher grades it with the two-way check / cross (no worded labels).
    await teacher.reload();
    await teacher.getByRole('tab', { name: 'Homework' }).click();
    await teacher.getByRole('button', { name: /Memorization\s*·\s*Al-Faatiha/ }).first().click();
    await teacher.getByRole('button', { name: 'Pass' }).click();
    await teacher.getByRole('button', { name: 'Mark reviewed' }).click();
    await expect(teacher.getByRole('img', { name: 'Pass' })).toBeVisible();

    // Outcome: the student sees the grade, read back from the server, as a check.
    await student.reload();
    await student.getByRole('tab', { name: 'Log' }).click();
    await expect(student.getByRole('img', { name: 'Pass' })).toBeVisible();

    // 7) To do tab merges exams, homework and new teacher notes, nearest date first;
    //    exams no longer live in the sidebar.
    const membershipId = teacher.url().split('/').pop()!;
    const day = (offset: number) => new Date(Date.now() + offset * 864e5).toLocaleDateString('en-CA');
    const now = new Date().toISOString();
    await teacherCtx.request.post('/api/test/tracker', { data: { seed: {
      homework: [{ id: `hw-${membershipId}`, membership_id: membershipId, prescribed_by: TEACHER_ID, group_id: null,
        type: 'memorization', deadline: day(5), page_start: 1, page_end: 1, surah: 1,
        ayah_start: null, ayah_end: null, instructions: null, created_at: now },
        // Submitted (has a linked log) → done, must not show in To Do.
        { id: `hw-done-${membershipId}`, membership_id: membershipId, prescribed_by: TEACHER_ID, group_id: null,
        type: 'memorization', deadline: day(3), page_start: 9, page_end: 9, surah: 2,
        ayah_start: null, ayah_end: null, instructions: null, created_at: now }],
      progress_log: [{ id: `log-done-${membershipId}`, membership_id: membershipId, homework_id: `hw-done-${membershipId}`,
        log_date: day(0), log_type: 'memorization', page_start: 9, page_end: 9, surah: 2, ayah_start: null, ayah_end: null,
        student_status: null, student_notes: null, teacher_status: null, teacher_comment: null, reviewed_at: null,
        created_at: now, updated_at: now }],
      exam: [{ id: `ex-${membershipId}`, membership_id: membershipId, scheduled_date: day(1), page_start: 2, page_end: 2,
        surah: 2, ayah_start: 1, ayah_end: 5, entries: [], status: 'scheduled', teacher_notes: null, created_at: now },
        // Graded → done, must not show in To Do.
        { id: `ex-done-${membershipId}`, membership_id: membershipId, scheduled_date: day(2), page_start: 3, page_end: 3,
        surah: 2, ayah_start: 6, ayah_end: 9, entries: [], status: 'passed', teacher_notes: null, created_at: now }],
      membership_note: [{ id: `note-${membershipId}`, membership_id: membershipId, author_id: TEACHER_ID,
        body: 'Revise juz amma', created_at: now }],
      agenda_item: [
        { id: `ag-open-${membershipId}`, membership_id: membershipId, author_id: TEACHER_ID, body: 'Recite Al-Mulk next time',
          done_at: null, created_at: now, updated_at: now },
        { id: `ag-done-${membershipId}`, membership_id: membershipId, author_id: TEACHER_ID, body: 'Already covered item',
          done_at: now, created_at: now, updated_at: now },
      ],
    } } });
    await student.reload();
    // Teacher's open agenda items show read-only under Next session; done ones stay hidden.
    const agenda = student.getByTestId('student-agenda');
    await expect(agenda).toContainText('Recite Al-Mulk next time');
    await expect(agenda).not.toContainText('Already covered item');
    await expect(agenda.getByRole('button')).toHaveCount(0);
    await expect(agenda.getByRole('checkbox')).toHaveCount(0);
    await expect(student.getByRole('tab', { name: 'To Do' })).toHaveAttribute('aria-selected', 'true');
    await expect(student.getByText('Exams', { exact: true })).toHaveCount(0);
    const todo = student.locator('.card').filter({ hasText: /New notes from your teacher|Scheduled|Due/ });
    await expect(todo).toHaveCount(3);
    await expect(todo.nth(0)).toContainText('New notes from your teacher');
    await expect(todo.nth(1)).toContainText('Scheduled');
    await expect(todo.nth(2)).toContainText('Due');
    // Opening Notes marks them seen → the item drops off the To do list.
    await todo.nth(0).click();
    await expect(student.getByText('Revise juz amma')).toBeVisible();
    await student.getByRole('tab', { name: 'To Do' }).click();
    await expect(student.getByText('New notes from your teacher')).toHaveCount(0);

    // 7b) Teacher marks the open homework ✓ straight from its card (no student
    //     submission) → it completes, and drops off the student's To Do.
    await teacher.reload();
    await teacher.getByRole('tab', { name: 'Homework' }).click();
    const hwHeader = teacher.getByRole('button', { name: /Memorize.*Faatiha/ });
    await hwHeader.click();
    const hwCard = teacher.locator('.card').filter({ has: hwHeader });
    await hwCard.getByRole('button', { name: 'Pass' }).click();
    await hwCard.getByRole('button', { name: 'Mark reviewed' }).click();
    await expect(hwCard.getByText('Completed')).toBeVisible();
    await student.reload();
    await expect(student.locator('.card').filter({ hasText: 'Due' })).toHaveCount(0);

    // 7c) A homework over two surahs is one item: one mark, one graded entry, completes both.
    await teacherCtx.request.post('/api/test/tracker', { data: { seed: {
      homework: [78, 79].map((surah) => ({ id: `hw-rev-${surah}-${membershipId}`, membership_id: membershipId, prescribed_by: TEACHER_ID,
        group_id: `grp-${membershipId}`, type: 'general_revision', deadline: day(4), page_start: 582, page_end: 583, surah,
        ayah_start: null, ayah_end: null, instructions: null, created_at: now })),
    } } });
    await teacher.reload();
    await teacher.getByRole('tab', { name: 'Homework' }).click();
    const revHeader = teacher.getByRole('button', { name: /^Review/ });
    await revHeader.click();
    const revCard = teacher.locator('.card').filter({ has: revHeader });
    await expect(revCard.getByRole('button', { name: 'Pass' })).toHaveCount(1);
    await revCard.getByRole('button', { name: 'Pass' }).click();
    await revCard.getByRole('button', { name: 'Mark reviewed' }).click();
    await expect(revCard.getByText('Completed')).toBeVisible();
    await revHeader.click(); // moved to Past, so it re-mounted collapsed
    await expect(revCard.getByRole('img', { name: 'Pass' })).toHaveCount(1);
    await teacher.reload();
    await teacher.getByRole('tab', { name: 'Homework' }).click();
    await expect(revHeader).toContainText('Completed');

    // Both surahs were graded as one, so the student's log shows one entry.
    await student.reload();
    await student.getByRole('tab', { name: 'Log' }).click();
    await expect(student.getByText(/Revision\s*·\s*An-Naba - An-Naazi/)).toHaveCount(1);

    // 8) Notes are a log type: no Notes tab, no Homework-due card; a text-only
    //    "Note" entry from the Log form lands in the Log feed and survives reload.
    await expect(student.getByRole('tab', { name: 'Notes' })).toHaveCount(0);
    await expect(student.getByText('Homework due')).toHaveCount(0);
    await student.getByRole('tab', { name: 'Log' }).click();
    await student.getByRole('button', { name: 'Log today' }).click();
    await student.getByRole('combobox').first().selectOption('note');
    await student.getByPlaceholder('Write your note here…').fill('Struggled with page 3');
    await student.getByRole('button', { name: 'Save', exact: true }).click();
    await student.reload();
    await student.getByRole('tab', { name: 'Log' }).click();
    await expect(student.getByText('Struggled with page 3')).toBeVisible();
    await expect(student.getByText('Revise juz amma')).toBeVisible();

    await teacherCtx.close();
    await studentCtx.close();
  });

  test('all students: a teacher of two circles sees who needs attention first, across both', async ({ page, context }) => {
    page.on('console', (msg) => { if (msg.type() === 'error') throw new Error(`[Browser Error] ${msg.text()}`); });
    const teacher = await asNewUser(context);
    const n = teacher.slice(0, 8);
    const day = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
    const now = new Date().toISOString();
    const statuses = [{ label: 'Good', polarity: 'positive' }, { label: 'Redo', polarity: 'negative' }];
    const circle = (id: string, name: string) => ({ id, name, teacher_id: teacher, invite_code: id, student_statuses: statuses, teacher_statuses: statuses, created_at: now });
    const member = (id: string, circle_id: string, user_id: string, role = 'student') => ({ id, circle_id, user_id, role, status: 'active', schedule: null, joined_at: now });
    const homework = (id: string, membership_id: string, deadline: string) => ({ id, membership_id, prescribed_by: teacher, group_id: null, type: 'memorization', deadline, page_start: 1, page_end: 1, surah: 1, ayah_start: null, ayah_end: null, instructions: null, created_at: now });
    const log = (id: string, membership_id: string, homework_id: string | null, teacher_status: string | null) => ({ id, membership_id, homework_id, log_date: day(-3), log_type: 'memorization', page_start: 1, page_end: 1, surah: 1, student_status: 'Good', teacher_status, reviewed_at: teacher_status ? now : null, created_at: now });
    const res = await page.request.post('/api/test/tracker', { data: { seed: {
      profiles: ['Amal', 'Badr', 'Zayd'].map((first_name) => ({ id: `${n}-${first_name}`, first_name, last_name: 'Test' })),
      circle: [circle(`${n}a`, 'Dawn'), circle(`${n}b`, 'Dusk')],
      membership: [
        member(`${n}-ta`, `${n}a`, teacher, 'teacher'), member(`${n}-tb`, `${n}b`, teacher, 'teacher'),
        member(`${n}-m1`, `${n}a`, `${n}-Amal`), member(`${n}-m2`, `${n}a`, `${n}-Badr`), member(`${n}-m3`, `${n}b`, `${n}-Zayd`),
      ],
      homework: [
        homework(`${n}-h1`, `${n}-m1`, day(-2)), // done and passed: not overdue
        homework(`${n}-h2`, `${n}-m3`, day(-2)), // failed: still owed
        homework(`${n}-h3`, `${n}-m3`, day(2)), // not due yet
      ],
      progress_log: [log(`${n}-l1`, `${n}-m1`, `${n}-h1`, 'Good'), log(`${n}-l2`, `${n}-m3`, `${n}-h2`, 'Redo'), log(`${n}-l3`, `${n}-m3`, null, null)],
    } } });
    expect(res.ok()).toBe(true);

    await page.goto(`/tracker/${n}a`);
    await page.getByRole('button', { name: 'All students' }).click();
    await expect(page).toHaveURL(/\/tracker\/overview$/);
    const waiting = page.locator('section', { has: page.getByRole('heading', { name: 'Needs attention' }) });
    await expect(waiting.getByRole('link')).toHaveCount(1);
    await expect(waiting.getByRole('link')).toContainText('Zayd Test');
    await expect(waiting.getByRole('link')).toContainText('Dusk');
    // What waits for a grade is graded right here: mark, save, and it stays gone after a reload.
    const queue = page.getByTestId('review-queue');
    await expect(queue.getByRole('listitem')).toHaveCount(1);
    await expect(queue.getByRole('listitem')).toContainText('Zayd Test');
    await queue.getByRole('button', { name: 'Pass' }).click();
    const saved = page.waitForResponse((r) => r.request().method() === 'POST' && !!r.request().headers()['next-action']);
    await queue.getByRole('button', { name: 'Save grades (1)' }).click();
    await expect(queue).toBeHidden();
    expect((await saved).ok()).toBe(true);
    await page.reload();
    await expect(waiting.getByRole('link')).toHaveCount(1);
    await expect(queue).toBeHidden();
    await expect(waiting.getByRole('link')).toContainText('1 overdue');
    const rest = page.locator('section', { has: page.getByRole('heading', { name: 'Everyone else' }) });
    await expect(rest.getByRole('link')).toHaveText([/Amal Test/, /Badr Test/]);
    await waiting.getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/tracker/${n}b/student/${n}-m3$`));
  });

  test('reviewing in the mushaf: each verdict opens the next submission, and the grades are stored', async ({ page, context }) => {
    page.on('console', (msg) => { if (msg.type() === 'error' && !`${msg.text()} ${msg.location().url}`.includes('fonts.gstatic.com')) throw new Error(`[Browser Error] ${msg.text()}`); });
    const teacher = await asNewUser(context);
    const n = teacher.slice(0, 8);
    const now = new Date().toISOString();
    const statuses = [{ label: 'Good', polarity: 'positive' }, { label: 'Redo', polarity: 'negative' }];
    const member = (id: string, user_id: string, role: string) => ({ id, circle_id: `${n}r`, user_id, role, status: 'active', schedule: null, joined_at: now });
    const log = (id: string, membership_id: string, p: number) => ({ id, membership_id, homework_id: null, log_date: now.slice(0, 10), created_at: now, log_type: 'memorization', surah: null, ayah_start: null, ayah_end: null, page_start: p, page_end: p, student_status: 'Partial', student_notes: `note ${id}`, teacher_status: null, teacher_comment: null, reviewed_at: null, graded_by: null });
    const res = await page.request.post('/api/test/tracker', { data: { seed: {
      profiles: [{ id: `${n}-a`, first_name: 'Amal', last_name: 'Test' }, { id: `${n}-b`, first_name: 'Badr', last_name: 'Test' }],
      circle: [{ id: `${n}r`, name: 'Review', teacher_id: teacher, invite_code: `${n}r`, student_statuses: [], teacher_statuses: statuses, created_at: now }],
      membership: [member(`${n}-t`, teacher, 'teacher'), member(`${n}-ma`, `${n}-a`, 'student'), member(`${n}-mb`, `${n}-b`, 'student')],
      progress_log: [log(`${n}-1`, `${n}-ma`, 582), log(`${n}-2`, `${n}-mb`, 562)],
      annotation_sets: ['a', 'b'].map((x) => ({ id: `${n}-set-${x}`, user_id: `${n}-${x}`, name: 'My Mushaf', is_default: true, created_at: now })),
    } } });
    expect(res.ok()).toBe(true);

    await page.goto(`/tracker/${n}r`);
    await page.getByRole('link', { name: 'Review in the mushaf' }).click();
    const card = page.getByTestId('reader-review');
    await expect(card).toContainText('Amal Test');
    await expect(card).toContainText(`note ${n}-1`);
    await expect(page).toHaveURL(new RegExp(`/share/${n}-set-a/582`));
    // The page belongs to the student, but the teacher is still in Circles.
    await expect(page.getByTestId('nav-rail').getByRole('link', { name: 'Circles' })).toHaveAttribute('aria-current', 'page');
    await card.getByRole('button', { name: 'Needs work' }).click();
    await expect(card).toContainText('Badr Test');
    await expect(page).toHaveURL(new RegExp(`/share/${n}-set-b/562`));
    await card.getByRole('button', { name: 'Pass' }).click();
    await expect(card).toContainText('All reviewed');
    await card.getByRole('link', { name: 'Back to students' }).click();
    await expect(page.getByRole('link', { name: /Amal Test/ }).first()).toBeVisible();
    await page.reload();
    await expect(page.getByRole('link', { name: /Amal Test/ }).first()).toBeVisible();
    await expect(page.getByTestId('review-queue')).toHaveCount(0); // stored, not only hidden
  });

  test('homework marked needs work moves to the next session', async ({ page, context }) => {
    page.on('console', (msg) => { if (msg.type() === 'error' && !`${msg.text()} ${msg.location().url}`.includes('fonts.gstatic.com')) throw new Error(`[Browser Error] ${msg.text()}`); });
    const teacher = await asNewUser(context);
    const n = teacher.slice(0, 8);
    const now = new Date().toISOString();
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const member = (id: string, user_id: string, role: string) => ({ id, circle_id: `${n}h`, user_id, role, status: 'active', joined_at: now,
      schedule: role === 'student' ? { weekdays: [0, 1, 2, 3, 4, 5, 6], time: '12:00', timezone: 'UTC' } : null });
    const res = await page.request.post('/api/test/tracker', { data: { seed: {
      profiles: [{ id: `${n}-s`, first_name: 'Amal', last_name: 'Test' }],
      circle: [{ id: `${n}h`, name: 'Redo', teacher_id: teacher, invite_code: `${n}h`, student_statuses: [], teacher_statuses: [{ label: 'Good', polarity: 'positive' }, { label: 'Redo', polarity: 'negative' }], created_at: now }],
      membership: [member(`${n}-t`, teacher, 'teacher'), member(`${n}-m`, `${n}-s`, 'student')],
      homework: [{ id: `${n}-hw`, membership_id: `${n}-m`, group_id: null, type: 'memorization', surah: 114, ayah_start: null, ayah_end: null, page_start: 604, page_end: 604, deadline: day(-3), instructions: null, prescribed_by: teacher, created_at: now }],
    } } });
    expect(res.ok()).toBe(true);

    await page.goto(`/tracker/${n}h/student/${n}-m`);
    await page.getByRole('tab', { name: /Homework/ }).click();
    const deadline = page.locator('input[type="date"]');
    await page.getByText('An-Naas').click();
    await expect(deadline).toHaveValue(day(-3));
    const saved = page.waitForResponse((r) => r.request().method() === 'POST' && !!r.request().headers()['next-action']);
    await page.getByRole('button', { name: 'Needs work' }).click();
    await page.getByRole('button', { name: 'Mark reviewed' }).click();
    expect((await saved).ok()).toBe(true);
    await page.reload();
    await page.getByRole('tab', { name: /Homework/ }).click();
    await page.getByText('An-Naas').click();
    await expect(deadline).not.toHaveValue(day(-3));
    expect(await deadline.inputValue() >= day(0)).toBe(true);
  });

  test('many circles and long names: the page opens at its top and student rows stay on screen', async ({ page, context }) => {
    page.on('console', (msg) => { if (msg.type() === 'error') throw new Error(`[Browser Error] ${msg.text()}`); });
    const teacher = await asNewUser(context);
    const n = teacher.slice(0, 8);
    const now = new Date().toISOString();
    const ids = Array.from({ length: 14 }, (_, i) => `${n}c${i}`);
    const member = (id: string, circle_id: string, user_id: string, role: string) => ({ id, circle_id, user_id, role, status: 'active', schedule: null, joined_at: now });
    const res = await page.request.post('/api/test/tracker', { data: { seed: {
      profiles: [{ id: `${n}-s`, first_name: 'Abdurrahman Muhammad', last_name: 'Abdulwahhab Al-Qahtani Al-Madani' }],
      circle: ids.map((id, i) => ({ id, name: `Circle ${i}`, teacher_id: teacher, invite_code: id, student_statuses: [], teacher_statuses: [], created_at: now })),
      membership: ids.flatMap((id) => [member(`${id}-t`, id, teacher, 'teacher'), member(`${id}-m`, id, `${n}-s`, 'student')]),
    } } });
    expect(res.ok()).toBe(true);
    const row = page.getByRole('main').or(page.locator('body')).first().getByRole('link', { name: /Abdurrahman/ });
    for (const id of [ids[0], ids[13]]) {
      await page.goto(`/tracker/${id}`);
      await expect(row).toBeVisible();
      expect(await page.evaluate(() => [scrollY, document.querySelector('.app-shell')!.scrollTop])).toEqual([0, 0]);
    }
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(row).toBeVisible();
    const box = (await row.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  });
});
