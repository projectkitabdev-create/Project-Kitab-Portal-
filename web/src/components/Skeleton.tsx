import type { CSSProperties, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * What a page looks like while it loads. Each page's shape is built from the page's own cards,
 * number tiles and columns, so dark and light, phone and laptop follow the real ones. When a page's
 * layout changes, change its line in SHAPES (scripts/ui-check.mjs, "steady-pages", compares them).
 */

const Bone = ({ w = '100%', h = 12, r }: { w?: number | string; h?: number; r?: number | string }) =>
  <span className="bone" style={{ width: w, height: h, borderRadius: r } as CSSProperties} />;
const times = (n: number, draw: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => draw(i));
/** Uneven widths, so lines read as words. The same every time: nothing shuffles between loads. */
const LINE = ['72%', '54%', '64%', '46%', '68%'];

const Text = ({ title = '42%', lines = 2 }: { title?: string; lines?: number }) => (
  <div className="sk-text"><Bone w={title} h={16} />{times(lines, (i) => <Bone key={i} w={LINE[i % 5]} />)}</div>
);
const Row = ({ i }: { i: number }) => <div className="sk-row"><Bone w={36} h={36} r={12} /><Text title={LINE[(i + 1) % 5]} lines={1} /></div>;
const Slip = ({ lines = 2 }: { lines?: number }) => <div className="issue sk-slip"><Bone w={48} h={52} r={14} /><Text lines={lines} /></div>;
const Card = ({ children, tall }: { children: ReactNode; tall?: number }) => <div className="card sk-card" style={tall ? { minHeight: tall } : undefined}>{children}</div>;
const Head = () => <Bone w={180} h={20} />;
const Column = ({ n = 1 }: { n?: number }) => <div className="sk-stack"><Head />{times(n, (i) => <Slip key={i} />)}</div>;

/** The member card, before its photo and code arrive. */
export const CardBone = () => <div className="sk-idcard" aria-hidden="true"><span className="bone" /></div>;

const BLOCKS: Record<string, () => ReactNode> = {
  stats: () => <div className="stats">{times(4, (i) => <div key={i} className="stat sk-stat"><Bone w="58%" /><Bone w={44} h={26} r={8} /><Bone w="74%" /></div>)}</div>,
  stats3: () => <div className="stats stats-3">{times(3, (i) => <div key={i} className="stat sk-stat"><Bone w="58%" /><Bone w={44} h={26} r={8} /><Bone w="74%" /></div>)}</div>,
  tabs: () => <div className="sk-line"><Bone w={320} h={48} /></div>,
  chips: () => <div className="sk-line"><Bone w={84} h={40} /><Bone w={140} h={40} /><Bone w={112} h={40} /></div>,
  search: () => <div className="sk-line sk-fields"><Bone h={46} r={12} /><Bone w={130} h={46} r={12} /><Bone w={130} h={46} r={12} /></div>,
  cols: () => <div className="sk-two"><Column n={2} /><Column /></div>,
  cards: () => <div className="sk-two">{times(2, (i) => <Card key={i} tall={220}><Text lines={4} /></Card>)}</div>,
  tiles: () => <div className="sk-two">{times(4, (i) => <Card key={i} tall={118}><Text lines={2} /></Card>)}</div>,
  globe: () => <div className="sk-globe"><span className="bone" /></div>,
  rows: () => <div className="sk-rows">{times(4, (i) => <Row key={i} i={i} />)}</div>,
  list: () => <div className="sk-stack">{times(4, (i) => <Slip key={i} lines={1} />)}</div>,
  table: () => <Card><Head /><div className="sk-table">{times(5, (i) => <div key={i}>{times(5, (j) => <Bone key={j} w={LINE[(i + j) % 5]} h={i ? 12 : 10} />)}</div>)}</div></Card>,
  work: () => (
    <div className="sk-work">
      <div className="sk-stack"><Bone w={180} h={48} /><div className="sk-wheel">{times(3, (i) => <Slip key={i} lines={1} />)}</div></div>
      <div className="sk-stack sk-wide"><Card tall={150}><Text title="60%" lines={2} /></Card><Card tall={420}><Text title="38%" lines={3} /><div className="sk-line"><Bone w={130} h={44} /><Bone w={150} h={44} /></div><Text lines={4} /></Card></div>
    </div>
  ),
  board: () => <div className="sk-lanes">{times(4, (i) => <div key={i} className="sk-stack"><div className="sk-lane-head"><Bone w="46%" h={14} /></div>{times(i % 2 ? 1 : 2, (j) => <Slip key={j} lines={1} />)}</div>)}</div>,
  month: () => (
    <div className="sk-aside"><div className="sk-grid7">{times(35, (i) => <div key={i}><Bone w={18} h={14} r={5} /></div>)}</div>
      <Card tall={260}><Text lines={2} /><Text lines={2} /></Card></div>
  ),
  fortnight: () => (
    <div className="sk-aside"><div className="sk-stack"><Bone w={320} h={48} /><div className="sk-days">{times(14, (i) => <div key={i} className="stat"><Bone w={44} h={14} /></div>)}</div></div>
      <div className="stats sk-stats2">{times(4, (i) => <div key={i} className="stat sk-stat"><Bone w="70%" /><Bone w={36} h={26} r={8} /></div>)}</div></div>
  ),
  drives: () => <div className="sk-aside"><div className="sk-stack">{times(2, (i) => <Card key={i} tall={200}><div className="sk-row"><Bone w={56} h={76} r={16} /><Text lines={4} /></div></Card>)}</div><Card tall={340}>{times(3, (i) => <Row key={i} i={i} />)}</Card></div>,
  people: () => <div className="sk-three">{times(6, (i) => <div key={i} className="sk-stack"><Head /><div className="issue sk-slip"><Bone w={44} h={44} r="50%" /><Text title="60%" lines={1} /></div></div>)}</div>,
  covers: () => <div className="sk-three">{times(6, (i) => <Card key={i} tall={180}><Text title="80%" lines={3} /></Card>)}</div>,
  shelf: () => <div className="sk-shelf">{times(11, (i) => <Bone key={i} h={[206, 220, 212, 190, 200, 218][i % 6]} r="6px 6px 2px 2px" />)}</div>,
  chart: () => <div className="sk-two sk-chart"><Card tall={300}><Head /><div className="sk-bars">{times(12, (i) => <Bone key={i} h={[60, 110, 84, 150, 96, 130][i % 6]} r="5px 5px 0 0" />)}</div></Card><Card tall={300}><Head />{times(3, (i) => <Text key={i} lines={1} />)}</Card></div>,
  kpis: () => <Card tall={300}><Head /><div className="sk-three">{times(3, (i) => <Text key={i} title="60%" lines={3} />)}</div></Card>,
  passport: () => <div className="sk-stack"><Card tall={124}><Head /><div className="sk-line">{times(3, (i) => <Bone key={i} w={40} h={40} r="50%" />)}</div></Card><Card tall={360}><Text title="30%" lines={3} /></Card></div>,
  profile: () => <div className="sk-two"><Card tall={560}><Head /><CardBone /></Card><div className="sk-stack"><Card tall={240}><Text lines={3} /></Card><Card tall={280}><Head />{times(3, (i) => <Row key={i} i={i} />)}</Card></div></div>,
  chats: () => <div className="sk-chats">{times(6, (i) => <div key={i} className="sk-row"><Bone w={42} h={42} r="50%" /><Text title={LINE[i % 5]} lines={1} /></div>)}</div>,
  messages: () => <div className="sk-messages"><div className="sk-stack"><Bone w={150} h={24} />{BLOCKS.chats()}</div><div /></div>
};

/** `own` is what the page draws by itself before its data; `wait` is what the data fills. */
type Shape = { title?: string; lead?: false; own?: string[]; wait: string[] };
const SHAPES: Record<string, Shape> = {
  '/work': { title: 'Pick what’s next', wait: ['work'] },
  '/workspace': { lead: false, own: ['chips'], wait: ['tabs', 'board'] },
  '/submissions': { title: 'Submissions', own: ['chips'], wait: ['tiles'] },
  '/library': { title: 'Work library', own: ['search'], wait: ['chips', 'covers'] },
  '/requests': { title: 'Requests between departments', wait: ['cols'] },
  '/campaigns': { title: 'Campaigns', wait: ['stats3', 'kpis'] },
  '/messages': { wait: ['messages'] },
  '/schedule': { title: 'Calendar', own: ['tabs'], wait: ['month'] },
  '/meetings': { title: 'Meetings', wait: ['cols'] },
  '/drives': { title: 'Drives and events', wait: ['drives'] },
  '/places': { title: 'Places', lead: false, own: ['tabs'], wait: ['globe'] },
  '/volunteering': { title: 'Volunteering', wait: ['tabs', 'stats', 'table', 'cards'] },
  '/volunteers': { title: 'Volunteers', own: ['tabs'], wait: ['stats', 'table'] },
  '/conduct': { title: 'Conduct on a drive', wait: ['cols'] },
  '/members': { title: 'Members', wait: ['stats', 'cards', 'table'] },
  '/team': { title: 'Meet the team', wait: ['people'] },
  '/leaves': { title: 'Leave', wait: ['cols'] },
  '/onboarding': { title: 'Your First Chapter', wait: ['tabs', 'passport'] },
  '/kpis': { title: 'KPIs', own: ['tabs'], wait: ['kpis'] },
  '/applicants': { title: 'Applicants', wait: ['cards', 'cols'] },
  '/pulse': { title: 'Team pulse', wait: ['cards'] },
  '/internships': { title: 'Internships', wait: ['cols'] },
  '/partners': { title: 'Partners', wait: ['stats', 'tabs', 'covers'] },
  '/fundraising': { title: 'Fundraising', wait: ['tabs', 'list'] },
  '/calendar': { title: 'Content calendar', wait: ['fortnight'] },
  '/insights': { title: 'Social insights', wait: ['search', 'stats', 'chart'] },
  '/press': { title: 'Press', wait: ['stats', 'tabs', 'list'] },
  '/blog': { title: 'Blog', wait: ['list'] },
  '/dashboard': { title: 'Dashboard', own: ['tabs'], wait: ['stats3', 'chart', 'table'] },
  '/council': { title: 'Council', wait: ['cards', 'cards'] },
  '/reports': { title: 'Reports', own: ['tabs'], wait: ['kpis'] },
  '/issues': { title: 'Issues and the escalation ladder', wait: ['stats', 'cols'] },
  '/workflows': { title: 'Workflow builder', wait: ['cards'] },
  '/records': { title: 'Records and history', own: ['chips', 'search'], wait: ['table'] },
  '/administration': { title: 'Administration', wait: ['stats', 'cards', 'cards'] },
  '/profile': { wait: ['profile'] },
  '/handbook': { title: 'Handbook shelf', wait: ['shelf'] },
  '/complaints': { title: 'Complaints', wait: ['cols'] },
  '/manual': { title: 'Portal manual', wait: ['rows'] },
  '/inbox': { title: 'Inbox', wait: ['list'] },
  '/search': { title: 'Search', lead: false, wait: ['search'] },
  '/joint-onboarding': { title: 'Joint onboarding', wait: ['list'] }
};

const useShape = () => {
  const { pathname } = useLocation();
  return SHAPES[pathname] ?? SHAPES[`/${pathname.split('/')[1]}`] ?? { wait: ['list'] };
};
const draw = (names: string[]) => names.map((n, i) => <div key={i}>{BLOCKS[n]()}</div>);

/** The part of a page its data will fill. The page has already drawn its title. */
export function PageBones({ label }: { label: string }) {
  const { wait } = useShape();
  return (
    <div role="status" aria-live="polite" className="sk">
      <span className="visually-hidden">{label}</span>
      <div className="sk-body" aria-hidden="true">{draw(wait)}</div>
    </div>
  );
}

/** A whole page, title included, for when even its title waits. */
export function PageSkeleton({ label }: { label: string }) {
  const shape = useShape();
  return (
    <div className="page box">
      {!shape.wait.includes('messages') && (
        <header className="page-header">
          <div>{shape.title ? <h1>{shape.title}</h1> : <div className="sk sk-title" aria-hidden="true"><Bone w={260} h={30} r={10} /></div>}</div>
          {shape.lead !== false && <div className="sk sk-lead" aria-hidden="true"><Bone w="min(100%, 520px)" h={14} /></div>}
        </header>
      )}
      <div role="status" aria-live="polite" className="sk">
        <span className="visually-hidden">{label}</span>
        <div className="sk-body" aria-hidden="true">{draw([...(shape.own ?? []), ...shape.wait])}</div>
      </div>
    </div>
  );
}

/** A panel or a short list: plain rows on the surface they sit on, never boxes. */
export function SkeletonList({ count = 3, label }: { count?: number; label: string }) {
  return (
    <div role="status" aria-live="polite" className="sk">
      <span className="visually-hidden">{label}</span>
      <div className="sk-rows" aria-hidden="true">{times(count, (i) => <Row key={i} i={i} />)}</div>
    </div>
  );
}
