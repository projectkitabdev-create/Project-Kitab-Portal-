import { test, expect, open, PERSONAS } from './helpers';

// The member profile adds no access: each role opens the same person and gets only the parts its own
// rights already gave it, read from the real database (web/src/lib/memberFiles.ts).
const TABS = {
  hr: ['Overview', 'Work', 'Drives', 'History', 'Private'],
  council: ['Overview', 'Work', 'Drives', 'History', 'Private'],
  io: ['Overview', 'Work', 'Leave']
};

for (const who of ['hr', 'council', 'io'] as const) {
  test(`${who} opens a member's profile and sees only their own parts of it`, async ({ as }) => {
    const page = await as(who);
    await open(page, `/members?person=${PERSONAS.volunteer.memberId}`);
    await expect(page.getByRole('heading', { level: 1, name: PERSONAS.volunteer.name })).toBeVisible();
    const tabs = page.getByRole('group', { name: `Show for ${PERSONAS.volunteer.name}` }).getByRole('button');
    await expect(tabs).toHaveText(TABS[who]);
    for (const name of TABS[who]) {
      await tabs.filter({ hasText: name }).click();
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('alert')).toHaveCount(0);
    }
  });
}

test('a volunteer cannot open a member profile', async ({ as }) => {
  const page = await as('volunteer');
  await open(page, `/members?person=${PERSONAS.head.memberId}`);
  await expect(page.getByText(PERSONAS.head.name)).toHaveCount(0);
});
