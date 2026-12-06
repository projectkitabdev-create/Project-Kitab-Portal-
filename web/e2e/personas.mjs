// The five synthetic sign-in personas of the end-to-end tests. tests/e2e/fixture.sql links each
// email to a member row with these roles. Synthetic only: example.org addresses, no real people.
export const PERSONAS = {
  volunteer: { email: 'e2e-volunteer@example.org', memberId: 'PK-E2E-VOL', name: 'Synthetic Volunteer' },
  head: { email: 'e2e-head@example.org', memberId: 'PK-E2E-HEAD', name: 'Synthetic Head' },
  hr: { email: 'e2e-hr@example.org', memberId: 'PK-E2E-HR', name: 'Synthetic HR' },
  io: { email: 'e2e-io@example.org', memberId: 'PK-E2E-IO', name: 'Synthetic IO' },
  council: { email: 'e2e-council@example.org', memberId: 'PK-E2E-EC', name: 'Synthetic Council' }
};
