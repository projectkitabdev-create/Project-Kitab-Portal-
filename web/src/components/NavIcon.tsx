/**
 * Small line icons for the navigation, so each space can be found by shape as well as by
 * name. Drawn on a 24px grid with round caps, in the current text colour.
 */
const PATHS: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9h-6v-6H9v6H3z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  grid: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
  conduct: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z M12 8v5 M12 16v.5',
  internships: 'M3 9l9-4 9 4-9 4z M7 11v4c0 1.5 2.2 3 5 3s5-1.5 5-3v-4 M21 9v5',
  records: 'M5 4h10l4 4v12H5z M15 4v4h4 M8 12h8 M8 16h8 M8 8h4',
  inbox: 'M3 13l3-8h12l3 8v6H3z M3 13h5l1 3h6l1-3h5',
  work: 'M4 8h16v11H4z M9 8V5h6v3 M4 13h16',
  focus: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M12 8v4l3 2',
  workspace: 'M4 5h4v14H4z M10 5h4v10h-4z M16 5h4v7h-4z',
  requests: 'M4 8h14 M15 5l3 3-3 3 M20 16H6 M9 13l-3 3 3 3',
  drives: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5',
  volunteering: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
  onboarding: 'M4 5h7v15H4z M13 5h7v15h-7z',
  contribution: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
  guide: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.6 M12 16.5v.5',
  profile: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6',
  workflows: 'M4 4h6v6H4z M14 14h6v6h-6z M7 10v3a2 2 0 0 0 2 2h5',
  leaves: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5 M9 14l6 4 M15 14l-6 4',
  complaints: 'M4 5h16v11H9l-5 4z M12 8v4 M12 14v.5',
  issues: 'M8 3v18 M16 3v18 M8 7h8 M8 12h8 M8 17h8',
  management: 'M9 5a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M3 19c.8-3 3.2-5 6-5s5.2 2 6 5 M16 7a2.5 2.5 0 1 1 0 5 M17 14c2 .4 3.4 2 4 4.5',
  members: 'M3 6h18v12H3z M9 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z M14 10h4 M14 14h4',
  campaigns: 'M4 10v4h3l8 4V6l-8 4z M18 9a4 4 0 0 1 0 6',
  dashboard: 'M4 4h7v7H4z M13 4h7v4h-7z M13 10h7v10h-7z M4 13h7v7H4z',
  joint: 'M3 20V11l4-3 4 3v9 M13 20V9l4-3 4 3v11 M2 20h20 M6 13h2 M16 12h2',
  operations: 'M4 17a8 8 0 0 1 16 0 M12 17l4-5',
  administration: 'M6 4v16 M12 4v16 M18 4v16 M4 9h4 M10 14h4 M16 7h4',
  reports: 'M4 20V11 M10 20V5 M16 20v-6 M3 20h18 M19 4l-4 4-3-2-4 4',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5 M8 14h3 M13 14h3 M8 17h3',
  fundraising: 'M12 20s-7-4.4-7-9.6A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.4C19 15.6 12 20 12 20z M12 3v2 M6.5 4.5l1 1.7 M17.5 4.5l-1 1.7',
  partners: 'M3 12l4-4 4 2 3-3 7 6 M3 12l5 5c.8.8 2 .8 2.8 0L13 15 M21 13l-6 6c-.8.8-2 .8-2.8 0 M10 10l4 4',
  blog: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z M13.5 7l3.5 3.5 M13 20h7',
  press: 'M3 10v4h3l6 4V6L6 10H3z M15 9a4 4 0 0 1 0 6 M18 6.5a7.5 7.5 0 0 1 0 11',
  places: 'M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z M12 7.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z',
  council: 'M3 9l9-5 9 5 M5 9v9 M10 9v9 M14 9v9 M19 9v9 M3 20h18',
  next: 'M5 12h13 M13 6l6 6-6 6',
  rail: 'M4 4h16v16H4z M9 4v16 M15 10l-2 2 2 2',
  expand: 'M4 4h16v16H4z M9 4v16 M13 10l2 2-2 2',
  messages: 'M4 5h16v11H9l-5 4z M8 9h8 M8 12h5',
  megaphone: 'M3 10v4h4l6 4V6L7 10z M17 9a4 4 0 0 1 0 6',
  back: 'M15 5l-7 7 7 7',
  send: 'M4 12h14 M13 6l6 6-6 6',
  reply: 'M9 7l-5 5 5 5 M4 12h10a6 6 0 0 1 6 6v1',
  flag: 'M5 21V4 M5 4h11l-2 4 2 4H5',
  pin: 'M9 4h6l-1 6 3 3H7l3-3z M12 13v7',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2.5v2 M12 19.5v2 M2.5 12h2 M19.5 12h2 M5.3 5.3l1.4 1.4 M17.3 17.3l1.4 1.4 M18.7 5.3l-1.4 1.4 M6.7 17.3l-1.4 1.4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  edit: 'M4 20h4L19 9l-4-4L4 16z M13 7l4 4',
  dots: 'M6 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2z M12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2z M18 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2z',
  close: 'M6 6l12 12 M18 6L6 18',
  plus: 'M12 5v14 M5 12h14',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 20h4',
  search: 'M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12z M15.5 15.5L20 20',
  more: 'M4 7h16 M4 12h16 M4 17h16',
  signout: 'M10 4H5v16h5 M14 8l4 4-4 4 M18 12H9'
};

export function NavIcon({ name }: { name: string }) {
  const d = PATHS[name];
  if (!d) return null;
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}
