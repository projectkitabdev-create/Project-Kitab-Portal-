import { test, expect, open, PERSONAS, type Persona } from './helpers';

// Every persona signs in and lands in their own workspace, and opens the screen their role is for.
const HOME_SCREEN: Record<Persona, string> = {
  volunteer: '/work',
  head: '/workspace?view=review',
  hr: '/members',
  io: '/dashboard?view=operations',
  council: '/council'
};

for (const who of Object.keys(PERSONAS) as Persona[]) {
  test(`${who} signs in and opens ${HOME_SCREEN[who]}`, async ({ as }) => {
    const page = await as(who);
    await open(page, '/');
    await expect(page.getByText('We could not verify your membership')).toHaveCount(0);
    await open(page, HOME_SCREEN[who]);
    // Wait for the screen's data calls to finish, then check none of them failed.
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
