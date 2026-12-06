import { test, expect, open, expectDone, card, RUN } from './helpers';

// Issues: HR raises one in Content Writing, the department head sends it up to the IO Manager,
// IO settles it, and HR is told in their Inbox.
test.describe.configure({ mode: 'serial' });
const title = `E2E turnout clash ${RUN}`;

test('HR raises an issue with the department head', async ({ as }) => {
  const page = await as('hr');
  await open(page, '/issues');
  await page.getByRole('button', { name: 'Raise an issue' }).click();
  const form = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Raise an issue' }) });
  await form.getByLabel('Department').selectOption('content_writing');
  await form.getByRole('radio', { name: /Day-to-day/ }).check();
  await form.getByLabel('Title (5 to 120 characters)').fill(title);
  await form.getByLabel('What happened (10+ characters)').fill('Two drives were booked for the same Saturday (synthetic).');
  await form.getByRole('button', { name: 'Raise it' }).click();
  await expectDone(page, 'Issue raised with the department head.');
});

test('head sends it up to the IO Manager', async ({ as }) => {
  const page = await as('head');
  await open(page, '/issues');
  const issue = card(page, title);
  await issue.getByRole('button', { name: 'Send up' }).click();
  await issue.getByLabel('Your recommendation (10+ characters)').fill('Move the second drive to Sunday.');
  await issue.getByRole('button', { name: 'Send up to the IO Manager' }).click();
  await expectDone(page, 'Sent up the ladder.');
  await expect(issue.getByText('IO Manager', { exact: true })).toBeVisible();
});

test('IO settles the issue', async ({ as }) => {
  const page = await as('io');
  await open(page, '/issues');
  const issue = page.locator('section').filter({ has: page.getByRole('heading', { name: /^With you/ }) })
    .locator('article').filter({ has: page.getByRole('heading', { name: title }) });
  await issue.getByRole('button', { name: 'Settle' }).click();
  await issue.getByLabel('How it was settled (10+ characters)').fill('Second drive moved to Sunday.');
  await issue.getByRole('button', { name: 'Mark settled' }).click();
  await expectDone(page, 'Issue settled.');
});

test('HR is told in the Inbox', async ({ as }) => {
  const page = await as('hr');
  await open(page, '/inbox');
  await expect(page.getByRole('heading', { name: 'Your issue is settled' }).first()).toBeVisible();
});
