import Link from 'next/link';
import './portal.css';
import Dash from '@/components/Dash.js';
import Ico from './Ico.js';
import { Alert } from '@/components/ui.js';
import { telHref } from '@/lib/portal.js';

const ICON = { overview: 'home', pass: 'qr', trip: 'car', itinerary: 'cal', agenda: 'list', meals: 'fork', documents: 'file', contacts: 'phone', requests: 'chat', guests: 'users', polls: 'poll' };
const hrefOf = (slug, key) => (key === 'overview' ? `/portal/${slug}` : `/portal/${slug}/${key}`);

// The guest's left menu: the event card and the tabs, grouped. Lives inside the sidebar of Dash.
function PortalNav({ d, tab }) {
  const { event, tabs } = d;
  const sections = [];
  for (const t of tabs) {
    const last = sections[sections.length - 1];
    if (last && last.name === t.section) last.items.push(t);
    else sections.push({ name: t.section, items: [t] });
  }
  return (
    <>
      <div className="pt-evcard">
        <div className="pt-ev-k">YOU ARE ATTENDING</div>
        <div className="pt-ev-t">{event.title}</div>
        <div className="pt-ev-s"><i />{['confirmed', 'attended'].includes(event.registration_status) ? 'Registration confirmed' : event.registration_status === 'pending' ? 'Waiting for approval' : event.registration_status === 'waitlisted' ? 'On the waitlist' : 'Registration not accepted'}</div>
      </div>
      {sections.map((s) => (
        <div key={s.name} className="pt-navsec">
          <div className="sec">{s.name}</div>
          {s.items.map((t) => (
            <Link key={t.key} href={hrefOf(event.slug, t.key)} title={t.label} className={`nav${tab === t.key ? ' act' : ''}`} aria-current={tab === t.key ? 'page' : undefined}>
              <span className="ic"><Ico n={ICON[t.key]} size={18} /></span>
              <span className="lbl">{t.label}</span>
              {t.badge ? <span className={`n pt-b-${t.badge.tone}`}>{t.badge.text}</span> : null}
            </Link>
          ))}
        </div>
      ))}
      <Link href="/portal" title="All my events" className="nav pt-allev"><span className="ic"><Ico n="back" size={18} /></span><span className="lbl">All my events</span></Link>
    </>
  );
}

// The page frame for every guest page: the dashboard, the left tabs, the top bar with the help desk call button, and on a phone a tab strip and a bottom bar.
export default function PortalFrame({ d, tab, sp = {}, title, sub, actions, children }) {
  const { event, tabs, helper } = d;
  const current = tabs.find((t) => t.key === tab);
  const crumb = (
    <div className="pt-crumb">
      <Link href="/portal">My events</Link><i>/</i>
      {tab === 'overview' ? <b>{event.title}</b> : <><Link href={`/portal/${event.slug}`}>{event.title}</Link><i>/</i><b>{current?.label || ''}</b></>}
    </div>
  );
  const help = helper && telHref(helper.phone) ? (
    <a className="pt-helpbtn" href={telHref(helper.phone)}><i className="pt-pulse" /><Ico n="phone" size={16} /> <span>Help desk</span> <b>{helper.phone}</b></a>
  ) : null;
  const bar = ['overview', 'pass', 'trip', 'itinerary', 'contacts'].map((k) => tabs.find((t) => t.key === k)).filter(Boolean);
  const BAR = { overview: ['home', 'Home'], pass: ['qr', 'Pass'], trip: ['car', 'Trip'], itinerary: ['cal', 'Plan'], contacts: ['phone', 'Help'] };
  return (
    <Dash active={`event:${event.slug}`} portalNav={<PortalNav d={d} tab={tab} />} crumb={crumb} topExtra={help}>
      <div className="pt">
        <nav className="pt-chips" aria-label="Sections">
          {tabs.map((t) => <Link key={t.key} href={hrefOf(event.slug, t.key)} className={tab === t.key ? 'on' : ''}>{t.label}</Link>)}
        </nav>
        <Alert error={sp.error} notice={sp.notice} />
        {title ? (
          <div className="pt-ph">
            <div><h1>{title}</h1>{sub ? <p>{sub}</p> : null}</div>
            {actions ? <div className="pt-ph-a">{actions}</div> : null}
          </div>
        ) : null}
        {children}
        {bar.length > 1 ? (
          <nav className="pt-tabbar" aria-label="Quick tabs">
            {bar.map((t) => <Link key={t.key} href={hrefOf(event.slug, t.key)} className={tab === t.key ? 'on' : ''}><Ico n={BAR[t.key][0]} size={22} /><small>{BAR[t.key][1]}</small></Link>)}
          </nav>
        ) : null}
      </div>
    </Dash>
  );
}
