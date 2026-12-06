import { test, expect, open, expectDone, RUN } from './helpers';

// Volunteering hours: the volunteer logs an edit of 1,500 words (1.5 h), the department head approves it.
test.describe.configure({ mode: 'serial' });
const output = `Proofread the newsletter draft ${RUN} (synthetic).`;

test('volunteer logs volunteering hours', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/volunteering');
  await page.getByRole('button', { name: 'Log volunteering' }).click();
  const form = page.getByRole('dialog', { name: 'Log volunteering' });
  await form.getByLabel('Department').selectOption('content_writing');
  await form.getByLabel('Activity').selectOption('content_editing');
  await form.getByLabel('Word count edited / proofread').fill('1500');
  // Two hours ago, in the browser's own time, as a datetime-local value.
  const finished = await page.evaluate(() => {
    const d = new Date(Date.now() - 2 * 3_600_000);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  });
  await form.getByLabel('When did you finish?').fill(finished);
  await form.getByLabel('What did you produce or do?').fill(output);
  await form.getByRole('button', { name: 'Submit for review' }).click();
  await expectDone(page, 'Submitted for review. Your reviewer has 5 working days.');
  await expect(page.getByRole('region', { name: 'My volunteering entries' })).toContainText('Editing or proofreading');
});

test('head approves the hours', async ({ as }) => {
  const page = await as('head');
  await open(page, '/volunteering');
  const item = page.locator('li.item').filter({ hasText: output });
  await item.getByLabel('I verified the output').check();
  await item.getByRole('button', { name: 'Approve' }).click();
  await expectDone(page, 'Entry approved.');
  await expect(page.locator('li.item').filter({ hasText: output })).toHaveCount(0);
});

test('volunteer sees the verified hours', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/volunteering');
  const verified = page.locator('.stat').filter({ hasText: 'Verified hours' });
  await expect(verified.locator('.stat-n')).toHaveText('1.5 h');
});
