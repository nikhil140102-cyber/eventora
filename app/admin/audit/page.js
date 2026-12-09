import Link from 'next/link';
import Dash from '@/components/Dash.js';
import { PageHead } from '@/components/ui.js';
import { guard } from '@/lib/guard.js';
import { db } from '@/lib/db.js';
import { clientFilter, userRoles } from '@/lib/permissions.js';
import { auditInClientsSql } from '@/lib/clients.js';
import { getSettings } from '@/lib/settings.js';
import { fmt } from '@/lib/format.js';
import { AREAS, ROLE_RANK, areaLabel, areaOf, areaPrefixes, describe, detailRows } from '@/lib/auditlog.js';

export const dynamic = 'force-dynamic';
const PER = 50;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Who did what, and when. Open to anyone who holds "View the audit log" (the Admin, the Owner and the Super Admin).
// By default an Admin does not see what a Super Admin did: the Super Admin is the developer's role, and the Admin is the client's.
// A Super Admin can turn that on in Platform settings.
export default async function AuditPage({ searchParams }) {
  const sp = await searchParams;
  const me = await guard('audit.view');
  const mine = (await userRoles(me.id)).map((r) => r.key);
  const senior = mine.includes('super_admin') || mine.includes('owner');
  const hideSuper = !senior && (await getSettings()).audit_show_super !== '1';

  const who = /^[0-9a-f-]{36}$/i.test(String(sp.who || '')) ? String(sp.who) : '';
  const area = AREAS.some((a) => a.key === sp.area) ? sp.area : '';
  const from = DAY_RE.test(String(sp.from || '')) ? String(sp.from) : '';
  const to = DAY_RE.test(String(sp.to || '')) ? String(sp.to) : '';
  const q = String(sp.q || '').trim().slice(0, 80);
  const page = Math.max(1, Math.min(1000, parseInt(sp.page, 10) || 1));

  // The filters, as one WHERE clause shared by the count, the page of rows and the list of people.
  const where = [];
  const args = [];
  const arg = (v) => { args.push(v); return `$${args.length}`; };
  // An admin sees only what happened inside their own client(s); a Super Admin sees every client.
  const scope = await clientFilter(me.id);
  if (scope !== null) where.push(auditInClientsSql(args.push(scope)));
  if (hideSuper) where.push(`not exists (select 1 from memberships sm join roles sr on sr.id = sm.role_id where sm.user_id = a.actor_id and sr.key = 'super_admin')`);
  if (who) where.push(`a.actor_id = ${arg(who)}::uuid`);
  if (area) where.push(`a.action like any(${arg(areaPrefixes(area))}::text[])`);
  if (from) where.push(`a.created_at >= (${arg(from)}::date)::timestamp at time zone 'Asia/Kolkata'`);
  if (to) where.push(`a.created_at < ((${arg(to)}::date) + 1)::timestamp at time zone 'Asia/Kolkata'`);
  if (q) {
    const like = arg(`%${q.replace(/[\\%_]/g, '\\$&')}%`);
    where.push(`(a.action ilike ${like} or u.full_name ilike ${like} or u.email ilike ${like} or tu.full_name ilike ${like} or tu.email ilike ${like} or te.title ilike ${like} or a.detail::text ilike ${like})`);
  }
  const joins = `from audit_log a
      left join users u on u.id = a.actor_id
      left join users tu on a.entity = 'user' and tu.id::text = a.entity_id
      left join events te on a.entity = 'event' and te.id::text = a.entity_id
      left join events de on de.id::text = a.detail->>'event_id'
      left join registrations rg on a.entity = 'registration' and rg.id::text = a.entity_id
      left join users ru on ru.id = rg.user_id
      left join guests gg on a.entity = 'guest' and gg.id::text = a.entity_id`;
  const clause = where.length ? `where ${where.join(' and ')}` : '';

  const total = (await db.one(`select count(*)::int as n ${joins} ${clause}`, args)).n;
  const pages = Math.max(1, Math.ceil(total / PER));
  const at = Math.min(page, pages);
  const rows = await db.rows(
    `select a.id, a.action, a.entity, a.entity_id, a.detail, a.created_at,
            u.id as actor_id, u.full_name as actor_name, u.email as actor_email,
            (select r.key from memberships m join roles r on r.id = m.role_id where m.user_id = a.actor_id
              order by array_position($${args.length + 1}::text[], r.key) limit 1) as actor_role,
            coalesce(nullif(tu.full_name, ''), tu.email) as target_user, te.title as target_event, de.title as detail_event,
            coalesce(nullif(ru.full_name, ''), ru.email, nullif(gg.full_name, '')) as target_person
       ${joins} ${clause}
      order by a.created_at desc, a.id desc
      limit ${PER} offset ${(at - 1) * PER}`,
    [...args, ROLE_RANK]
  );
  // The "Who" list: everyone who appears in the log, minus the people this viewer is not shown.
  const peopleWhere = [];
  const peopleArgs = [];
  if (scope !== null) { peopleArgs.push(scope); peopleWhere.push(auditInClientsSql(peopleArgs.length)); }
  if (hideSuper) peopleWhere.push(`not exists (select 1 from memberships sm join roles sr on sr.id = sm.role_id where sm.user_id = a.actor_id and sr.key = 'super_admin')`);
  const people = await db.rows(
    `select distinct u.id, u.full_name, u.email from audit_log a join users u on u.id = a.actor_id
      ${peopleWhere.length ? `where ${peopleWhere.join(' and ')}` : ''}
      order by u.full_name, u.email`,
    peopleArgs
  );

  const keep = { who, area, from, to, q };
  const href = (over) => {
    const p = new URLSearchParams(Object.entries({ ...keep, ...over }).filter(([, v]) => v));
    const t = p.toString();
    return t ? `/admin/audit?${t}` : '/admin/audit';
  };
  const filtered = Boolean(who || area || from || to || q);
  const ROLE_LABEL = { super_admin: 'Super Admin', owner: 'Owner', admin: 'Admin', event_manager: 'Event manager', reception: 'Registration desk', photographer: 'Photographer', intern: 'Intern', vendor: 'Vendor', client: 'Client', attendee: 'Guest' };

  return (
    <Dash active="audit">
      <PageHead title="Audit log" sub="Who changed what, and when. Roles, access, events, registrations, photos and more are all recorded here." />

      <form method="get" action="/admin/audit" className="card audit-filter">
        <div className="af-grid">
          <div><label htmlFor="af-who">Who</label>
            <select id="af-who" name="who" defaultValue={who}><option value="">Everyone</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</select></div>
          <div><label htmlFor="af-area">What kind of change</label>
            <select id="af-area" name="area" defaultValue={area}><option value="">Everything</option>{AREAS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></div>
          <div><label htmlFor="af-from">From</label><input id="af-from" type="date" name="from" defaultValue={from} /></div>
          <div><label htmlFor="af-to">To</label><input id="af-to" type="date" name="to" defaultValue={to} /></div>
          <div className="af-q"><label htmlFor="af-q">Search</label><input id="af-q" name="q" defaultValue={q} placeholder="A name, an event or a word" /></div>
        </div>
        <div className="af-actions"><button className="small" style={{ marginTop: 0 }}>Show</button>{filtered ? <Link className="btn secondary small" style={{ marginTop: 0 }} href="/admin/audit">Clear filters</Link> : null}
          <span className="muted small" style={{ marginLeft: 'auto' }}>{total === 0 ? 'No entries' : `${(at - 1) * PER + 1}–${(at - 1) * PER + rows.length} of ${total}`}</span></div>
      </form>

      <div className="card tight">
        {rows.length === 0 ? <p className="muted" style={{ padding: '1rem 1.2rem', margin: 0 }}>{filtered ? 'Nothing matches these filters.' : 'Nothing has been recorded yet.'}</p> : (
          <table className="tbl-pad audit-tbl"><thead><tr><th>When</th><th>Who</th><th>What happened</th><th>Kind</th></tr></thead>
            <tbody>{rows.map((r) => {
              const extra = detailRows(r);
              return (
                <tr key={r.id}>
                  <td className="small nowrap">{fmt(r.created_at)}</td>
                  <td>{r.actor_id ? <><b>{r.actor_name || r.actor_email}</b>{r.actor_role ? <span className={`audit-role r-${r.actor_role}`}>{ROLE_LABEL[r.actor_role] || r.actor_role}</span> : null}{r.actor_name ? <div className="muted small">{r.actor_email}</div> : null}</> : <span className="muted">System</span>}</td>
                  <td>{describe(r)}{extra.length ? <details className="audit-more"><summary>Details</summary><dl>{extra.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></details> : null}</td>
                  <td className="small muted nowrap">{areaLabel(areaOf(r.action))}</td>
                </tr>
              );
            })}</tbody></table>
        )}
      </div>

      {pages > 1 ? (
        <div className="audit-pager">
          {at > 1 ? <Link className="btn secondary small" href={href({ page: at - 1 })}>&larr; Newer</Link> : <span />}
          <span className="muted small">Page {at} of {pages}</span>
          {at < pages ? <Link className="btn secondary small" href={href({ page: at + 1 })}>Older &rarr;</Link> : <span />}
        </div>
      ) : null}
    </Dash>
  );
}
