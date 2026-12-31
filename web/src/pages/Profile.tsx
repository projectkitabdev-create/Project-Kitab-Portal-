import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { onThemeChange, setThemeChoice, themeChoice } from '../lib/theme';
import { QuietSetting } from '../components/QuietSetting';
import { CardBone } from '../components/Skeleton';
import { setSoundEnabled, soundEnabled } from '../lib/sound';
import { useProfile } from '../lib/session';
import { describeRoles, plainWords, roleLabel, tierLabel } from '../lib/labels';
import { loadTitles, rolesBesideTitles, titlesOf } from '../lib/titles';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { StatusSetting } from '../components/MessagePresence';
import { rows, useAction, useLoad } from '../lib/data';
import { loadTeam, setTeamLines, useTeam } from '../lib/team';
import { supabase } from '../lib/supabase';
import { loadContribution } from '../lib/contribution';
import {
  CARD_STYLES, loadMyCard, photoUrl, preparePhoto, removePhoto, savePhoto, setCardStyle, setPhotoVisibility,
  type CardStyle, type MyCard, type PhotoVisibility
} from '../lib/card';
import { messageFor } from '../lib/errors';
import { MemberCard, type CardFaceData } from '../components/MemberCard';
import { CardShare } from '../components/CardShare';
import { SkillsCard } from '../components/SkillsCard';
import { Field, Notice, ViewSwitch } from '../components/Ui';
import { PushSetting } from '../components/PushSetting';
import { DevicesSetting } from '../components/DevicesSetting';
import { CalendarFeedSetting } from '../components/GoogleCalendar';
import { VibrationSetting } from '../components/VibrationSetting';
import { messageChimeOn, setMessageChimeOn } from '../lib/feedback';

type CapabilityRow = { capability_code: string; label: string; capability_group: string };

/** What a member can do, in words, grouped the way the role templates group them. */
function PermissionList({ codes }: { codes: string[] }) {
  const { data } = useLoad(() => rows<CapabilityRow>(supabase.from('capabilities').select('capability_code, label, capability_group')), []);
  if (!data) return <p className="muted">Loading…</p>;
  const byCode = new Map(data.map((c) => [c.capability_code, c]));
  const groups = new Map<string, string[]>();
  for (const code of codes) {
    const c = byCode.get(code);
    const group = c?.capability_group ?? 'Other';
    groups.set(group, [...(groups.get(group) ?? []), c?.label ?? plainWords(code)]);
  }
  return (
    <div className="perm-groups">
      {[...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([group, labels]) => (
        <div key={group}>
          <h3>{group}</h3>
          <ul>{[...new Set(labels)].sort().map((l) => <li key={l}>{l}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}

type NoticeState = { kind: 'ok' | 'error'; text: string } | null;

const VISIBILITY: { value: PhotoVisibility; label: string; hint: string }[] = [
  { value: 'members', label: 'Other members', hint: 'Anyone signed in to the portal can see it.' },
  { value: 'only_me', label: 'Only me', hint: 'Only you see it. Others see your initials.' }
];

/** The card's design, photo and who can see the photo. */
function CardPanel({ memberId, card, onChange }: { memberId: string; card: MyCard; onChange: (next: Partial<MyCard>) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ blob: Blob; preview: string } | null>(null);
  const [choice, setChoice] = useState<PhotoVisibility | null>(null);

  useEffect(() => () => { if (pending) URL.revokeObjectURL(pending.preview); }, [pending]);

  const run = async (work: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await work(); setNotice({ kind: 'ok', text: ok }); }
    catch (e) { setNotice({ kind: 'error', text: messageFor(e, 'That didn’t save. Please try again.') }); }
    finally { setBusy(false); }
  };

  const pickStyle = (style: CardStyle) => {
    if (style === card.style) return;
    const before = card.style;
    onChange({ style });   // show it at once; put it back if the save fails
    setCardStyle(style).catch((e) => { onChange({ style: before }); setNotice({ kind: 'error', text: messageFor(e) }); });
  };

  const picked = async (file: File | undefined) => {
    if (!file) return;
    try {
      const blob = await preparePhoto(file);
      setPending({ blob, preview: URL.createObjectURL(blob) }); setChoice(null); setNotice(null);
    } catch (e) { setNotice({ kind: 'error', text: messageFor(e) }); }
  };

  const save = () => run(async () => {
    if (!pending || !choice) return;
    const path = await savePhoto(memberId, pending.blob, choice);
    onChange({ photoPath: path, photoVisibility: choice });
    setPending(null);
  }, 'Photo saved');

  return (
    <div className="mc-controls">
      <div>
        <h3>Card design</h3>
        <ViewSwitch label="Card design" value={card.style} options={CARD_STYLES} onChange={pickStyle} />
      </div>

      <div>
        <h3>Photo</h3>
        {pending ? (
          <div className="mc-ask">
            <div className="mc-ask-head"><img src={pending.preview} alt="Your new photo" /><span>This is how your photo will be cropped.</span></div>
            <fieldset>
              <legend>Who can see your photo?</legend>
              {VISIBILITY.map((v) => (
                <label key={v.value}>
                  <input type="radio" name="photo-visibility" value={v.value} checked={choice === v.value} onChange={() => setChoice(v.value)} />
                  <span>{v.label}<small>{v.hint}</small></span>
                </label>
              ))}
            </fieldset>
            <div className="mc-photo-row">
              <button type="button" className="btn btn-primary" disabled={!choice || busy} onClick={save}>{busy ? 'Saving…' : 'Save photo'}</button>
              <button type="button" className="btn btn-text" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <div className="mc-photo-row">
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => input.current?.click()}>
                {card.photoPath ? 'Change photo' : 'Add a photo'}
              </button>
              {card.photoPath && (
                <button type="button" className="btn btn-text" disabled={busy}
                  onClick={() => run(async () => { await removePhoto(); onChange({ photoPath: null, photoVisibility: 'only_me' }); }, 'Photo removed')}>
                  Remove photo
                </button>
              )}
            </div>
            <p className="muted">JPG, PNG or WebP. It’s cropped to a square and shrunk before it’s uploaded.</p>
            {card.photoPath && (
              <ViewSwitch label="Who can see your photo" value={card.photoVisibility}
                options={VISIBILITY.map(({ value, label }) => ({ value, label }))}
                onChange={(v) => { if (v !== card.photoVisibility) run(async () => { await setPhotoVisibility(v); onChange({ photoVisibility: v }); }, v === 'members' ? 'Members can now see your photo' : 'Only you can see your photo now'); }} />
            )}
          </>
        )}
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden
          onChange={(e) => { void picked(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <Notice notice={notice} />
    </div>
  );
}

export function ProfilePage() {
  const profile = useProfile();
  const { byId } = useDepartments();
  const m = profile.member;
  const appointed = profile.roles.filter((r) => r.roleCode !== 'regular_member');

  const { data: loaded } = useLoad(loadMyCard, []);
  const { data: contribution } = useLoad(loadContribution, []);
  const { data: titleData } = useLoad(loadTitles, []);
  const myTitles = titlesOf(m.memberId, titleData);
  const [card, setCard] = useState<MyCard | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => { if (loaded) setCard(loaded); }, [loaded]);
  useEffect(() => {
    let live = true;
    void photoUrl(card?.photoPath ?? null).then((u) => { if (live) setPhoto(u); });
    return () => { live = false; };
  }, [card?.photoPath]);

  const tier = m.tier ? tierLabel(m.tier) : null;
  const faces: CardFaceData | null = card && {
    style: card.style,
    name: m.displayName,
    memberId: m.memberId,
    roleLine: myTitles[0] ?? (m.memberType === 'appointed_role'
      ? (appointed[0] ? roleLabel(appointed[0].roleCode) : 'Appointed role')
      : ['Volunteer', tier].filter(Boolean).join(' · ')),
    membershipLine: m.memberType === 'appointed_role' ? 'Appointed role' : ['Regular member', tier?.split(' · ')[0]].filter(Boolean).join(' · '),
    // Primary department first: the card front names at most two (MemberCard, Details).
    departments: [...profile.departments].sort((x, y) => Number(y === m.primaryDepartmentId) - Number(x === m.primaryDepartmentId))
      .map((id) => ({ id, name: departmentName(byId, id), colour: departmentColour(byId, id) })),
    memberSince: card.memberSince,
    photoUrl: photo,
    credit: contribution ? { hours: contribution.totals.hours, tasks: contribution.totals.tasks, certificates: contribution.totals.certificates } : null,
    verifyUrl: `${window.location.origin}/verify/${encodeURIComponent(m.memberId)}`
  };

  return (
    <div className="page box">
      <header className="page-header">
        <h1>{m.displayName}</h1>
        <p className="page-context">My profile</p>
        <p className="lead">This is how Project Kitab currently records your membership. Only HR can change these details.</p>
      </header>

      {/* Prototype D: the card on the left; membership, roles and settings beside it on a laptop. */}
      <div className="profile-cols">
      <section className="card profile-card" aria-labelledby="card-heading">
        <h2 id="card-heading">Member card</h2>
        <p className="muted">Open the card to turn it over. A coordinator can scan the code on the back to check your membership is current.</p>
        {faces && card ? (
          <div className="mc-layout">
            <div className="mc-card-col">
              <MemberCard data={faces} />
              <CardShare photoShared={card.photoVisibility === 'members'}
                card={{ style: faces.style, name: faces.name, roleLine: faces.roleLine, departments: faces.departments, memberSince: faces.memberSince, photoUrl: faces.photoUrl }} />
            </div>
            <CardPanel memberId={m.memberId} card={card} onChange={(next) => setCard((c) => c && { ...c, ...next })} />
          </div>
        ) : <div className="sk"><p role="status" className="visually-hidden">Loading your card</p><CardBone /></div>}
      </section>

      <div className="profile-side">
      <section className="card" aria-labelledby="status-heading">
        <h2 id="status-heading">Your status</h2>
        <p className="muted">People you share a conversation with see this on your card in Messages.</p>
        <StatusSetting />
      </section>

      <SkillsCard />

      <section className="card" aria-labelledby="membership-heading">
        <h2 id="membership-heading">Membership</h2>
        <ul className="mem-rows">
          {(profile.departments.length ? [m.primaryDepartmentId, ...profile.departments.filter((d) => d !== m.primaryDepartmentId)] : [m.primaryDepartmentId]).filter(Boolean).map((d, i) => (
            <li key={d} className="mem-row">
              <span className="ibox" aria-hidden="true">{departmentName(byId, d).slice(0, 1)}</span>
              <span><strong>{departmentName(byId, d)}</strong><small>{i === 0 ? `Primary department · ${m.memberType === 'appointed_role' ? 'Appointed role' : 'Member'}` : 'Also a member'}</small></span>
            </li>
          ))}
        </ul>
        <dl className="facts">
          <dt>Google account</dt><dd>{m.email}</dd>
          <dt>Member ID</dt><dd>{m.memberId}</dd>
          <dt>Membership type</dt><dd>{m.memberType === 'appointed_role' ? 'Appointed role' : 'Regular member'}</dd>
          {m.tier && (<><dt>Tier</dt><dd>{tierLabel(m.tier)}</dd></>)}
        </dl>
      </section>


      <section className="card" aria-labelledby="roles-heading">
        <h2 id="roles-heading">Appointed roles</h2>
        {myTitles.length > 0 && (
          <p>Title: <strong>{myTitles.join(', ')}</strong>. A title is a name only; it does not change what you can do.</p>
        )}
        {appointed.length === 0 && myTitles.length === 0 ? (
          <p className="muted">You have no appointed roles. Appointments are made by the Executive Council.</p>
        ) : (
          <ul>
            {describeRoles(rolesBesideTitles(appointed, myTitles), (id) => departmentName(byId, id)).map((line) => <li key={line}>{line}</li>)}
          </ul>
        )}
        <details>
          <summary>What can I do in the portal? ({new Set(profile.capabilities.map((c) => c.code)).size} things)</summary>
          <PermissionList codes={[...new Set(profile.capabilities.map((c) => c.code))]} />
        </details>
      </section>

      <TeamLines memberId={m.memberId} />

      <div className="settings-group" role="group" aria-labelledby="settings-heading">
        <p id="settings-heading" className="settings-title">Settings</p>
        <CalendarFeedSetting />
        <PushSetting />
        <QuietSetting />
        <VibrationSetting />
        <ThemeSetting />
        <SoundSetting />
        <DevicesSetting />
      </div>
      </div>
      </div>
    </div>
  );
}

/** Meet the team: the two lines on this member's card, shown only while they hold a seat. */
function TeamLines({ memberId }: { memberId: string }) {
  const team = useTeam();
  const [ask, setAsk] = useState('');
  const [about, setAbout] = useState('');
  const after = useCallback(async () => { await loadTeam(true); }, []);
  const { busy, notice, run } = useAction(after);
  useEffect(() => { setAsk(team?.mine?.ask ?? ''); setAbout(team?.mine?.about ?? ''); }, [team?.mine?.ask, team?.mine?.about]);
  if (!team?.seats.some((s) => s.memberId === memberId && !s.open)) return null;
  return (
    <section className="card" aria-labelledby="team-lines-heading">
      <h2 id="team-lines-heading">On Meet the team</h2>
      <p className="muted">Members see both lines on your card in Meet the team. Volunteers see your photo, name, role and “Ask me about”. Leave a line empty to hide it.</p>
      <Notice notice={notice} />
      <form className="form" onSubmit={(e) => { e.preventDefault(); void run(() => setTeamLines(ask, about), 'Saved. Your card shows them now.'); }}>
        <Field label="Ask me about" hint={`${ask.length} of 80 characters`}>
          <input value={ask} maxLength={80} onChange={(e) => setAsk(e.target.value)} placeholder="For example, planning a drive day" />
        </Field>
        <Field label="Something about me" hint={`${about.length} of 120 characters`}>
          <input value={about} maxLength={120} onChange={(e) => setAbout(e.target.value)} />
        </Field>
        <button type="submit" className="btn btn-primary" disabled={busy}>Save</button>
      </form>
    </section>
  );
}

/** Dark, light or the device's own setting, kept per device. */
function ThemeSetting() {
  const choice = useSyncExternalStore(onThemeChange, themeChoice);
  return (
    <section className="card" aria-labelledby="theme-heading">
      <h2 id="theme-heading">Light or dark</h2>
      <p className="meta">Saved on this device only.</p>
      <div className="plan-seg" role="group" aria-labelledby="theme-heading">
        {([['dark', 'Dark'], ['light', 'Light'], ['system', 'Match device']] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={choice === k} onClick={() => setThemeChoice(k)}>{label}</button>))}
      </div>
    </section>
  );
}

/** Interaction sounds and the new-message chime, both on by default, kept per device. */
function SoundSetting() {
  const [on, setOn] = useState(soundEnabled);
  const [chime, setChime] = useState(messageChimeOn);
  return (
    <section className="card" aria-labelledby="sound-heading">
      <h2 id="sound-heading">Sounds</h2>
      <label className="check-row">
        <input type="checkbox" checked={on} onChange={(e) => { setSoundEnabled(e.target.checked); setOn(e.target.checked); }} />
        <span>Play small sounds when you press buttons, tick boxes and hover over your member card. This is saved on this device only.</span>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={chime} onChange={(e) => { setMessageChimeOn(e.target.checked); setChime(e.target.checked); }} />
        <span>Play a chime when a new message or announcement pops up while the portal is open. Also saved on this device only.</span>
      </label>
    </section>
  );
}
