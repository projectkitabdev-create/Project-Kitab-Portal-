import { test, expect, open, expectDone, card, isoDay, RUN, PERSONAS } from './helpers';

// Leave: the volunteer asks for a day off, HR approves it, and the volunteer's Inbox shows the
// notification.
test.describe.configure({ mode: 'serial' });
const reason = `Family wedding out of town ${RUN} (synthetic).`;
// Next month, so it never overlaps another run's leave on the same database.
const day = isoDay(30 + (parseInt(RUN, 36) % 60));

test('volunteer asks for leave', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/leaves');
  await page.getByRole('button', { name: 'Ask for leave' }).click();
  const form = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Ask for leave' }) });
  await form.getByLabel('Kind of leave').selectOption('family');
  await form.getByLabel(/^From( |$)/).fill(day);
  await form.getByLabel('To (up to 90 days)').fill(day);
  await form.getByLabel('Reason (10+ characters)').fill(reason);
  await form.getByRole('button', { name: 'Ask for leave' }).click();
  await expectDone(page, 'Leave asked for. HR has been told.');
  await expect(page.locator('article').filter({ hasText: reason })).toContainText('Family leave');
});

test('HR approves the leave', async ({ as }) => {
  const page = await as('hr');
  await open(page, '/leaves');
  const leave = card(page, `${PERSONAS.volunteer.name}: family leave`).filter({ hasText: reason });
  await leave.getByRole('button', { name: 'Approve' }).click();
  await leave.getByLabel('Note for the member (optional)').fill('Enjoy the wedding.');
  await leave.getByRole('button', { name: 'Approve leave' }).click();
  await expectDone(page, /approved\.$/);
});

test('the volunteer gets the notification in the Inbox', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/inbox');
  const item = page.locator('li').filter({ has: page.getByRole('heading', { name: /your leave is approved$/ }) }).filter({ hasText: 'Enjoy the wedding.' });
  await expect(item).toHaveCount(1);
});
