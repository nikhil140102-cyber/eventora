import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead, Progress, Stat } from '@/components/ui.js';
import { requireUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt, whereText } from '@/lib/format.js';
import { eventFeatures } from '@/lib/features.js';
import { docLabel, isPhotoId } from '@/lib/docstore.js';
import { hasDeskFace, isImageMime } from '@/lib/deskview.js';
import { toggleArrival, scanArrival, confirmArrival } from '@/app/actions/staff.js';
import QrScanner from '@/components/QrScanner.js';
import EntryModal from '@/components/EntryModal.js';
import { Field, Fields } from '@/components/EntryField.js';
import { editDeskPerson, addWalkIn } from '@/app/actions/reception.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // finding a face on an ID can take a while the first time

const SHOWS = [['all', 'Everyone'], ['todo', 'Still to arrive'], ['in', 'Arrived'], ['guest', 'Guests'], ['host', 'Hosts']];

// The welcome desk on the event day: every guest and host of the event, one big button each to mark them arrived.
// Only names, companies and designations are shown here, no emails or phone numbers. People with the reception.edit permission can also edit the list.
export default async function ReceptionEvent({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const event = await db.one('select id, slug, title, status, starts_at, timezone, venue, format, online_url from events where slug = $1 and deleted_at is null', [slug]);
  if (!event) notFound();
  if (!(await can(user.id, 'reception.desk', event.id))) redirect('/forbidden');

  // Only people with the reception.edit permission (Super Admin, Admin, Event manager, Registration desk) can change the list.
  const canEdit = await can(user.id, 'reception.edit', event.id);
  // With reception.id_check and the Documents module on, a scanned pass shows the guest's ID so the desk can match the face before checking them in.
  // The registration desk sees the ID blurred, with only the face and the printed name clear; Hotel reception (document.original) sees the document exactly as uploaded and also gets the ID column below.
  const docsOn = (await eventFeatures(event.id)).has('documents');
  const canIdCheck = (await can(user.id, 'reception.id_check', event.id)) && docsOn;
  const canOriginal = (await can(user.id, 'document.original', event.id)) && docsOn;
  const q = String(sp.q || '').trim().slice(0, 80);
  const show = SHOWS.some(([k]) => k === sp.show) ? sp.show : 'all';
  const everyone = await db.rows(
    `select id, registration_id, full_name, company, designation, side, status from guests
      where event_id = $1 and ($2 = '' or full_name ilike $3 or company ilike $3)
      order by (status = 'attended'), full_name`,
    [event.id, q, `%${q}%`]
  );
  const all = await db.rows('select side, status from guests where event_id = $1', [event.id]);
  const arrived = all.filter((g) => g.status === 'attended').length;
  const hostsIn = all.filter((g) => g.side === 'host' && g.status === 'attended').length;
  const hostsAll = all.filter((g) => g.side === 'host').length;
  const rows = everyone.filter((g) => (show === 'todo' ? g.status !== 'attended' : show === 'in' ? g.status === 'attended' : show === 'guest' ? g.side === 'guest' : show === 'host' ? g.side === 'host' : true));
  // Hotel reception: the ID documents of each guest, to open as uploaded.
  const idDocs = new Map();
  if (canOriginal) {
    const ds = await db.rows(
      `select id, guest_id, registration_id, doc_type, kind, mime, desk_face from guest_documents where event_id = $1 and status <> 'rejected' order by (doc_type = 'address_proof'), uploaded_at`,
      [event.id]
    );
    for (const d of ds.filter(isPhotoId)) {
      for (const key of [d.guest_id, d.registration_id]) {
        if (!key) continue;
        const list = idDocs.get(key) || [];
        if (!list.some((x) => x.id === d.id)) list.push(d);
        idDocs.set(key, list);
      }
    }
  }
  const docsOf = (g) => {
    const out = [];
    for (const d of [...(idDocs.get(g.id) || []), ...(g.registration_id ? idDocs.get(g.registration_id) || [] : [])]) if (!out.some((x) => x.id === d.id)) out.push(d);
    return out;
  };
  const here = `/reception/${event.slug}`;
  const href = (s) => `${here}?${new URLSearchParams({ ...(q ? { q } : {}), show: s })}`;

  const keep = (<><input type="hidden" name="slug" value={event.slug} /><input type="hidden" name="q" value={q} /><input type="hidden" name="show" value={show} /></>);
  const fieldsFor = (g, pre) => (
    <Fields>
      <Field id={`${pre}-name`} label="Name" wide><input id={`${pre}-name`} name="full_name" required defaultValue={g?.full_name || ''} /></Field>
      <Field id={`${pre}-co`} label="Company"><input id={`${pre}-co`} name="company" defaultValue={g?.company || ''} /></Field>
      <Field id={`${pre}-des`} label="Designation"><input id={`${pre}-des`} name="designation" defaultValue={g?.designation || ''} /></Field>
      <Field id={`${pre}-side`} label="Type"><select id={`${pre}-side`} name="side" defaultValue={g?.side === 'host' ? 'host' : 'guest'}><option value="guest">Guest</option><option value="host">Host</option></select></Field>
      {g ? (
        <Field id={`${pre}-arr`} label="Arrival"><select id={`${pre}-arr`} name="arrival" defaultValue={g.status === 'attended' ? 'arrived' : g.status === 'not_attended' ? 'not_attended' : 'expected'}><option value="expected">Expected</option><option value="arrived">Arrived</option><option value="not_attended">Not attending</option></select></Field>
      ) : (
        <div className="modal-field tick"><label htmlFor={`${pre}-in`}><input id={`${pre}-in`} type="checkbox" name="arrived" defaultChecked /> Mark as arrived now</label></div>
      )}
    </Fields>
  );

  return (
    <Dash active={`event:${event.slug}`}>
      <PageHead crumb={<><Link href="/reception">Registration desk</Link> / {event.title}</>} title={event.title} sub={`${fmt(event.starts_at, event.timezone) || 'Date to be announced'} · ${whereText(event)}`} />
      <Alert error={sp.error} notice={sp.notice} />
      <div className="grid stats">
        <Stat value={arrived} label="Arrived" note={all.length ? `${Math.round((arrived * 100) / all.length)}% of ${all.length}` : null} />
        <Stat value={all.length - arrived} label="Still to arrive" />
        <Stat value={`${hostsIn}/${hostsAll}`} label="Hosts arrived" />
      </div>
      <div className="card flat"><Progress value={arrived} max={all.length} /></div>
      <QrScanner slug={event.slug} scan={scanArrival} confirm={confirmArrival} idCheck={canIdCheck} />

      <div className="card tight">
        <form className="toolbar" method="get">
          <input className="search" name="q" defaultValue={q} placeholder="Find a name or company" autoComplete="off" />
          <input type="hidden" name="show" value={show} />
          <button className="secondary small" style={{ marginTop: 0 }}>Search</button>
          {q ? <Link className="muted small" href={href(show).replace(/q=[^&]*&?/, '')}>Clear</Link> : null}
        </form>
        <div className="chips-row no-print">{SHOWS.map(([k, l]) => <Link key={k} href={href(k)} className={`chip-link${show === k ? ' act' : ''}`}>{l}</Link>)}
          {canEdit ? (
            <span style={{ marginLeft: 'auto' }}>
              <EntryModal title="Add a walk-in" formId="walk-in" label="Add a walk-in" saveLabel="Add">
                <form id="walk-in" action={addWalkIn}>{keep}{fieldsFor(null, 'walk-in')}</form>
              </EntryModal>
            </span>
          ) : null}
        </div>
        <table className="tbl-pad desk">
          <thead><tr><th>Name</th><th>Company</th><th>Type</th>{canOriginal ? <th>ID documents</th> : null}<th className="right" /></tr></thead>
          <tbody>{rows.map((g) => (
            <tr key={g.id} className={g.status === 'attended' ? 'picked' : ''}>
              <td><b>{g.full_name}</b>{g.designation ? <div className="muted small">{g.designation}</div> : null}</td>
              <td className="muted">{g.company}</td>
              <td><Badge tone={g.side === 'host' ? 'indigo' : 'grey'}>{g.side === 'host' ? 'Host' : 'Guest'}</Badge></td>
              {canOriginal ? (
                <td>
                  {docsOf(g).length ? docsOf(g).map((d) => (
                    <div key={d.id} className="doc-line">
                      <a href={`/documents/${d.id}`} target="_blank" rel="noreferrer">{docLabel(d)}</a>
                      {isImageMime(d.mime) ? <Link className="muted small" href={`/documents/${d.id}/mark`} title="Choose what the registration desk sees">{hasDeskFace(d) ? 'Desk view ✓' : 'Desk view: set'}</Link> : <span className="muted small" title="A PDF cannot be cut, so the registration desk does not see it">PDF</span>}
                    </div>
                  )) : <span className="muted small">None uploaded</span>}
                </td>
              ) : null}
              <td className="right"><div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
                {g.status === 'not_attended' ? <span className="muted small">Marked not attending</span> : (
                  <form action={toggleArrival}>
                    <input type="hidden" name="id" value={g.id} /><input type="hidden" name="return_to" value={here} /><input type="hidden" name="q" value={q} /><input type="hidden" name="show" value={show} />
                    <button className={`desk-btn${g.status === 'attended' ? ' secondary' : ''}`}>{g.status === 'attended' ? '✓ Arrived · Undo' : 'Mark arrived'}</button>
                  </form>
                )}
                {canEdit ? (
                  <EntryModal trigger="edit" title={`Edit: ${g.full_name}`} formId={`dg-${g.id}`}>
                    <form id={`dg-${g.id}`} action={editDeskPerson}><input type="hidden" name="id" value={g.id} />{keep}{fieldsFor(g, `dg-${g.id}`)}</form>
                  </EntryModal>
                ) : null}
              </div></td>
            </tr>
          ))}</tbody>
        </table>
        {rows.length === 0 ? <div className="empty">{all.length === 0 ? 'No guests on the list yet.' : 'No one matches.'}</div> : null}
      </div>
    </Dash>
  );
}
