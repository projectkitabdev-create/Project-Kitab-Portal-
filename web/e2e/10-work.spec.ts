import { test, expect, open, expectDone, RUN, PERSONAS } from './helpers';

// Work: the department head assigns, the volunteer submits, the head approves.
test.describe.configure({ mode: 'serial' });
const title = `E2E reading list ${RUN}`;

test('head assigns a task to the volunteer', async ({ as }) => {
  const page = await as('head');
  await open(page, '/management');
  await page.getByRole('combobox', { name: /^Department/ }).selectOption('content_writing');
  const form = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Assign a task' }) });
  await form.getByRole('checkbox', { name: PERSONAS.volunteer.name, exact: true }).check();
  await form.getByLabel('Title').fill(title);
  await form.getByLabel('Description').fill('Prepare the reading list for next week (synthetic e2e task).');
  await form.getByRole('button', { name: 'Assign', exact: true }).click();
  await expectDone(page, 'Task assigned.');
  await expect(page.getByRole('region', { name: 'Department assignments' })).toContainText(title);
});

test('volunteer submits the work', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/work');
  await page.getByRole('link', { name: new RegExp(title) }).click();
  const task = page.getByRole('dialog', { name: title });
  await task.getByLabel('What did you do?').fill('Drafted the list with ten titles (synthetic).');
  await task.getByRole('button', { name: 'Submit for review' }).click();
  await expectDone(page, 'Submitted for review.');
  await expect(task.getByText('Your work is with your reviewer.')).toBeVisible();
});

test('head approves the submission', async ({ as }) => {
  const page = await as('head');
  await open(page, '/management');
  await page.getByRole('combobox', { name: /^Department/ }).selectOption('content_writing');
  const item = page.locator('li.item').filter({ has: page.getByRole('heading', { name: title }) });
  await item.getByLabel('Review note').fill('Looks good.');
  await item.getByRole('button', { name: 'Approve' }).click();
  await expectDone(page, 'Work approved.');
  await expect(page.locator('li.item').filter({ hasText: title })).toHaveCount(0);
});

test('volunteer sees the task finished', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, '/work');
  await expect(page.getByRole('region', { name: 'Finished assignments' })).toContainText(title);
});
