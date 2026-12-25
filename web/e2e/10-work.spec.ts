import { test, expect, open, expectDone, RUN, PERSONAS } from './helpers';

// Work: the department head assigns, the volunteer submits, the head approves.
test.describe.configure({ mode: 'serial' });
const title = `E2E reading list ${RUN}`;

test('head assigns a task to the volunteer', async ({ as }) => {
  const page = await as('head');
  // Department management became the Board's Review and Team tabs on 12 Dec 2026.
  await open(page, '/workspace?dept=content_writing');
  await page.getByRole('button', { name: 'Assign a task' }).click();
  const form = page.getByRole('dialog').locator('section').filter({ has: page.getByRole('heading', { name: 'Assign a task' }) });
  await form.getByRole('checkbox', { name: PERSONAS.volunteer.name, exact: true }).check();
  await form.getByLabel('Title').fill(title);
  await form.getByLabel('Description').fill('Prepare the reading list for next week (synthetic e2e task).');
  await form.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await open(page, '/workspace?dept=content_writing&view=team');
  await expect(page.getByRole('region', { name: 'Department assignments' })).toContainText(title);
});

test('volunteer submits the work', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/work');
  await page.getByRole('link', { name: new RegExp(title) }).click();
  // On a laptop the task opens on the page, beside the wheel.
  const task = page.getByRole('region', { name: `Task: ${title}` });
  await task.getByLabel('What did you do?').fill('Drafted the list with ten titles (synthetic).');
  await task.getByRole('button', { name: 'Submit for review' }).click();
  await expectDone(page, 'Submitted for review.');
  await expect(task.getByText('Your work is with your reviewer.')).toBeVisible();
});

test('head approves the submission', async ({ as }) => {
  const page = await as('head');
  await open(page, '/workspace?dept=content_writing&view=review');
  const item = page.locator('li.item').filter({ has: page.getByRole('heading', { name: title }) });
  await item.getByLabel('Review note').fill('Looks good.');
  await item.getByRole('button', { name: 'Approve' }).click();
  await expectDone(page, 'Work approved and added to the library.');
  await expect(page.locator('li.item').filter({ hasText: title })).toHaveCount(0);
});

test('volunteer sees the task finished', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/work');
  await expect(page.getByRole('region', { name: 'Finished and cancelled' })).toContainText(title);
});

test('volunteer finds it in the work library', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/library');
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
});
