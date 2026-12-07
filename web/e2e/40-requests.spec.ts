import { test, expect, open, expectDone, card, isoDay, RUN } from './helpers';

// Requests between departments: the volunteer (Content Writing) asks PR and Outreach for copy;
// the head of PR and Outreach accepts it and names an owner.
test.describe.configure({ mode: 'serial' });
const title = `E2E launch captions ${RUN}`;

test('volunteer sends a request to another department', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/requests');
  await page.getByRole('button', { name: 'New request' }).click();
  const form = page.locator('section').filter({ has: page.getByRole('heading', { name: 'New request' }) });
  // By role, not label text: the label wraps the select, so its text also holds the chosen option.
  await form.getByRole('combobox', { name: 'To', exact: true }).selectOption('pr');
  await form.getByRole('radio', { name: /^Copy/ }).check();
  await form.getByLabel('Title (5 to 120 characters)').fill(title);
  await form.getByLabel('Brief (20+ characters)').fill('Five captions for the reading drive launch post, in English (synthetic).');
  await form.getByLabel('Needed by').fill(isoDay(7));
  await form.getByRole('button', { name: 'Send request' }).click();
  await expectDone(page, 'Request sent. Its department replies within 1 working day.');
  await expect(card(page, title)).toContainText('Waiting for a reply');
});

test('head of the receiving department accepts it', async ({ as }) => {
  const page = await as('head');
  await open(page, '/requests');
  const request = card(page, title);
  await request.getByRole('button', { name: 'Accept' }).click();
  const owner = request.getByLabel('Owner');
  await expect(owner.locator('option')).not.toHaveCount(0);
  await owner.selectOption({ label: 'Synthetic Head (you)' });
  await request.getByLabel('Note for the requester (optional)').fill('On it this week.');
  await request.getByRole('button', { name: 'Accept', exact: true }).click();
  await expectDone(page, 'Request accepted.');
  await expect(request).toContainText('Accepted');
});

test('volunteer sees it accepted, with an owner', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/requests');
  const request = card(page, title);
  await expect(request).toContainText('Accepted');
  await expect(request).toContainText('owner Synthetic Head');
});
