// The guide clips after Part 1. Each clip merges the made-up data of existing screen checks (so every
// page it visits has something real-looking to show), then walks through the pages with short captions.
// Only features that are built and live are covered; nothing here is a mock-up.

/**
 * steps: { href, title?, look: [[selector, caption, index?], ...] }
 * A selector that finds nothing on screen is skipped, so a clip never stops half way.
 */
const CARD = 'main .card, main section, main li';

const CLIPS = [
  { name: 'guide-2-volunteer', beats: 14, from: ['volunteering', 'drives', 'leaves', 'profile-card', 'complaints', 'onboarding'],
    title: 'Volunteers and tiers', sub: 'Part 2 · Your volunteering', steps: [
      { href: '/onboarding', say: 'First: your induction.', look: [[CARD, 'Tick each step.', 0]] },
      { href: '/profile', say: 'Your profile and card.', look: [['.mc-card-col', 'Your member card.', 0], [CARD, 'Scan it to verify.', 1]] },
      { href: '/volunteering', say: 'Log your hours.', look: [[CARD, 'Hours, checked by a lead.', 0], [CARD, 'Certificates unlock here.', 1]] },
      { href: '/drives', say: 'Drives: sign up and show up.', look: [[CARD, 'Pick a drive.', 0]] },
      { href: '/leaves', say: 'Need time away?', look: [[CARD, 'Ask for leave.', 0]] },
      { href: '/complaints', say: 'Something wrong? Tell HR privately.', look: [[CARD, 'Only HR sees it.', 0]] }
    ] },
  { name: 'guide-3-managers', beats: 12, from: ['workspace-actions', 'work', 'requests', 'reports', 'drives-actions'],
    title: 'Managers and directors', sub: 'Part 3 · Run your department', steps: [
      { href: '/workspace', say: 'Your department workspace.', look: [[CARD, 'Assign a task.', 0], [CARD, 'Review what comes back.', 1]] },
      { href: '/work', say: 'Every task, one wheel.', look: [[CARD, 'Late work first.', 0]] },
      { href: '/requests', say: 'Ask another department.', look: [[CARD, 'Requests are tracked.', 0]] },
      { href: '/reports', say: 'Monthly reports.', look: [[CARD, 'Write it. Send it. On time.', 0]] },
      { href: '/drives', say: 'Plan drives.', look: [[CARD, 'Slots, briefing, attendance.', 0]] }
    ] },
  { name: 'guide-4-hr', beats: 12, from: ['members', 'conduct', 'leaves', 'onboarding', 'internships'],
    title: 'HR Lead and Department HR', sub: 'Part 4 · People', steps: [
      { href: '/members', say: 'Members: the whole registry.', look: [[CARD, 'Invite. Change tier. Every change audited.', 1]] },
      { href: '/onboarding', say: 'Check inductions.', look: [[CARD, 'Approve or send back.', 0]] },
      { href: '/conduct', say: 'Conduct notes.', look: [[CARD, 'HR decides. Notes stay private.', 0]] },
      { href: '/leaves', say: 'Decide leave.', look: [[CARD, 'See who is away.', 0]] },
      { href: '/internships', say: 'Interns and their reports.', look: [[CARD, 'Supervisors sign off.', 0]] }
    ] },
  { name: 'guide-5-operations', beats: 10, from: ['operations', 'campaigns', 'issues', 'partners'],
    title: 'Operations and Campaigns', sub: 'Part 5 · Keep it moving', steps: [
      { href: '/operations', say: 'Operations: the whole picture.', look: [[CARD, 'Spot what is stuck.', 0]] },
      { href: '/issues', say: 'Issues climb a ladder.', look: [[CARD, 'Manager, then director, then board.', 0]] },
      { href: '/campaigns', say: 'Campaigns.', look: [[CARD, 'Status, team, work.', 0]] },
      { href: '/partners', say: 'Partners.', look: [[CARD, 'One owner. Every step logged.', 0]] }
    ] },
  { name: 'guide-6-council', beats: 10, from: ['council', 'administration', 'dashboard', 'records'],
    title: 'Council and Managing Trustee', sub: 'Part 6 · Govern', steps: [
      { href: '/council', say: 'The Council.', look: [[CARD, 'Vote on appointments.', 0], [CARD, 'Policies need a majority.', 1]] },
      { href: '/administration', say: 'Administration.', look: [[CARD, 'Structure and invitations.', 0]] },
      { href: '/dashboard', say: 'Dashboard.', look: [[CARD, 'The organisation, live.', 0]] },
      { href: '/records', say: 'Records.', look: [[CARD, 'Every action has a trail.', 0]] }
    ] },
  { name: 'guide-7-messages', beats: 12, from: ['messages-phase4'], path: '/messages?c=dep:DEP-SYN1', title: 'Messages', sub: 'Part 7 · Talk to your team', custom: async (page, g) => {
    const msg = (id) => page.locator('#msg-' + id);
    await g.visit('/messages?c=dep:DEP-SYN1');
    await g.say('Your team, in one place.', 1300); await g.beat();
    await g.spotSel('.msg-poll', 0, 600); await g.say('Vote in polls.', 1100); await g.unspot(100);
    await g.press(page.locator('#msg-MSG-L1 .msg-poll button').first(), { after: 500 }); await g.beat();
    await g.spotSel('.msg-event', 0, 600); await g.say('Say if you are going.', 1200); await g.unspot(100);
    await g.press(msg('MSG-L2').getByRole('button', { name: 'Going', exact: true }), { after: 500 }); await g.beat();
    await g.spotSel('.msg-meet', 0, 600); await g.say('Meet links get a Join button.', 1400); await g.unspot(100); await g.beat();
    const field = page.getByLabel('Message Synthetic Outreach');
    await g.say('Mention a whole role.', 900);
    await g.type(field, '@Vol', { delay: 70 });
    await g.spotSel('[aria-label="People to mention"]', 0, 700); await g.unspot(100);
    await g.press(page.getByRole('list', { name: 'People to mention' }).getByRole('button', { name: /^Volunteer/ }).first(), { after: 200 });
    await field.press('End'); await g.type(field, ' meet at ten', { delay: 55 });
    await g.beat();
    await g.cue('tap_01'); await field.press('Enter'); await g.say('Sent.', 900); await g.beat();
    await g.say('Polls. Events. Send later.', 1000);
    await g.press(page.getByRole('button', { name: 'Stickers and more' }), { after: 500 });
    await g.spotSel('[role="dialog"]', 0, 900); await g.unspot(100);
    await page.keyboard.press('Escape'); await g.hush(200); await g.beat();
    await g.press(page.locator('.msg-title'), { after: 500 });
    await g.spotSel('form.msg-form', 0, 800); await g.say('Moderators set the rules.', 1400); await g.unspot(100); await g.beat();
  } }
];

export function defineClips(scenarios, base) {
  const byName = (n) => scenarios.find((s) => s.name === n);
  return CLIPS.map((c) => {
    const parts = c.from.map(byName).filter(Boolean);
    const merged = (key) => Object.assign({}, ...parts.map((p) => p[key] ?? {}));
    return {
      ...base, name: c.name, path: c.path ?? '/', session: true, profile: parts[0]?.profile, wait: 1500, beats: c.beats,
      tables: merged('tables'), rpcs: merged('rpcs'),
      departments: parts.flatMap((p) => p.departments ?? []).filter((d, i, a) => a.findIndex((x) => x.department_id === d.department_id) === i),
      roles: parts.flatMap((p) => p.roles ?? []),
      guide: async (page, g) => {
        await g.chapter(c.title, c.sub);
        await g.beat();
        if (c.custom) await c.custom(page, g);
        for (const step of c.steps ?? []) {
          await g.visit(step.href);
          await g.say(step.say, 1300);
          await g.beat();
          for (const [sel, cap, i = 0] of step.look) {
            if (await g.spotSel(sel, i, 600)) { await g.say(cap, 1400); await g.unspot(100); }
          }
          await g.hush(100);
        }
        await g.success();
        await g.chapter('Done.', 'Next clip', 1100);
        await g.beat();
      }
    };
  });
}
