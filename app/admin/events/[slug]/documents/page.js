import Link from 'next/link';
import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import { Stat } from '@/components/ui.js';
import { AutoCheck } from '@/components/DocPicker.js';
import { reviewDocument, sendDocumentReminders, setGuestChecked, uploadDocumentForGuest } from '@/app/actions/documents.js';
import DocRemindBar from '@/components/DocRemindBar.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';
import { DOC_SLOTS, isPhotoId, purgeExpiredDocuments } from '@/lib/docstore.js';
import { isImageMime } from '@/lib/deskview.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // finding a face on an ID can take a while the first time

export default async function DocumentsTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e, user } = await loadAdminEvent(slug, 'document.review');
  // Emailing people needs the Email permission too; without it the tick boxes and Email buttons are not shown.
  const canEmail = await can(user.id, 'email.send', e.id);
  await purgeExpiredDocuments();
  const missingOnly = sp.show === 'missing';
  const people = await db.rows(
    `select g.id as guest_id, g.full_name, g.email, g.phone, g.side,
            coalesce((select json_agg(json_build_object('id', d.id, 'type', d.doc_type, 'status', d.status, 'file', d.file_name, 'size', d.size, 'kind', d.kind, 'at', d.uploaded_at, 'note', d.note, 'delete_after', d.delete_after, 'mime', d.mime, 'face', (d.desk_face is not null), 'checked', (d.desk_checked_at is not null), 'src', d.desk_source) order by d.uploaded_at)
                        from guest_documents d where d.guest_id = g.id), '[]'::json) as docs
       from guests g
      where g.event_id = $1 and g.status <> 'not_attended' order by g.side, g.full_name`,
    [e.id]
  );
  const total = people.length;
  const have = people.filter((p) => p.docs.length > 0).length;
  const verified = people.filter((p) => p.docs.some((d) => d.status === 'verified')).length;
  const waiting = people.filter((p) => p.docs.some((d) => d.status === 'uploaded')).length;
  const shown = missingOnly ? people.filter((p) => p.docs.length === 0) : people;
  const here = `/admin/events/${e.slug}/documents`;

  return (
    <EventFrame event={e} tab="documents" sp={sp}>
      <div className="grid stats">
        <Stat value={total} label="Guests and hosts" />
        <Stat value={have} label="Uploaded" note={`${total - have} still to upload`} tone={total - have ? 'amber' : undefined} />
        <Stat value={waiting} label="To review" tone={waiting ? 'amber' : undefined} />
        <Stat value={verified} label="Verified" />
      </div>
      <div className="card tight">
        <div className="toolbar">
          <b>ID documents</b>
          <span className="muted small">For hotel pre-check-in. Everyone on the Guests and Hosts lists is listed here: guests upload their own from their portal, or you can upload for them here. Each person has two documents: Document 1 for identity verification and Document 2 for address verification. Pick what it is, choose the file and upload; open it with View, and tick the last box once it is checked. Files are stored encrypted, opened only here, by the guest and by Hotel reception, and deleted automatically after the retention period. The registration desk never sees the document as uploaded: it gets the ID photo blurred beyond reading, with only the face and the printed name clear (JPG or PNG; a PDF cannot be blurred this way and is not shown), the face found automatically or marked here with Desk face. Every time someone on the team opens one it is written to the audit log.</span>
          <span style={{ marginLeft: 'auto' }} className="row">
            <Link className={`btn small ${missingOnly ? '' : 'secondary'}`} href={missingOnly ? here : `${here}?show=missing`}>{missingOnly ? 'Show everyone' : 'Only people with nothing uploaded'}</Link>
            <Link className="btn small secondary" href={`/admin/events/${e.slug}/email?template=bulk_documents_reminder&group=no_documents`}>Email the ones who have not</Link>
          </span>
        </div>
        {canEmail ? (
          <>
            <form id="remind-form" action={sendDocumentReminders}><Hid eventId={e.id} tab="documents" /></form>
            <DocRemindBar />
          </>
        ) : null}
        <table className="tbl-pad sticky-first wide-tbl doc-tbl">
          <thead><tr><th>Guest / host</th>{DOC_SLOTS.map((sl) => <th key={sl.key}>Document {sl.n}<span className="muted small" style={{ display: 'block', fontWeight: 500 }}>{sl.title}</span></th>)}<th className="ctr">Pre-check-in done</th>{canEmail ? <th className="ctr">Reminder</th> : null}</tr></thead>
          <tbody>
            {shown.map((p) => {
              const allChecked = p.docs.length > 0 && p.docs.every((d) => d.status === 'verified');
              return (
                <tr key={p.guest_id}>
                  <td className="doc-guest">{canEmail && p.email ? <input type="checkbox" name="guest_id" value={p.guest_id} form="remind-form" data-missing={p.docs.length === 0 ? '1' : '0'} className="doc-pick" aria-label={`Select ${p.full_name || p.email}`} /> : null}<b>{p.full_name || p.email}</b>{p.side === 'host' ? <span className="muted small"> · host</span> : null}<div className="muted small">{p.email}</div>{p.phone ? <div className="muted small">{p.phone}</div> : null}</td>
                  {DOC_SLOTS.map((sl) => {
                    const d = p.docs.find((x) => x.type === sl.key);
                    const uf = `u-${sl.key}-${p.guest_id}`;
                    return (
                      <td key={sl.key} className="doc-slot">
                        {d ? (
                          <div className="doc-link">
                            <b className="small">{d.kind || sl.title}</b>
                            <a href={`/documents/${d.id}`} target="_blank" rel="noreferrer" title={`${d.file} · ${Math.max(1, Math.round(d.size / 1024))} KB · ${d.status}`}>View</a>
                            <i className={`ddot ${d.status}`} title={d.status} />
                            {isPhotoId({ doc_type: d.type, kind: d.kind }) ? (
                              isImageMime(d.mime)
                                ? <Link className="small desk-state" href={`/documents/${d.id}/mark`} title="Choose what stays clear on the blurred ID the registration desk sees: the face, and optionally the printed name">{d.face ? (d.src === 'manual' ? 'Desk face ✓ (marked)' : 'Desk face ✓') : d.checked ? 'Desk: no face found, mark it' : 'Desk: not searched yet'}</Link>
                                : <span className="muted small desk-state" title="A PDF cannot be cut, so the registration desk never sees it. Upload a JPG or PNG to give the desk a face to match.">Desk: PDF, not shown</span>
                            ) : null}
                            <details className="doc-more">
                              <summary aria-label="More for this document" title="Note, reject or delete">⋯</summary>
                              <form action={reviewDocument}>
                                <Hid eventId={e.id} tab="documents" id={d.id} />
                                <input name="note" placeholder="Note (optional)" defaultValue={d.note || ''} />
                                <div className="row" style={{ gap: 6 }}>
                                  <button name="decision" value="reject" className="small secondary">Reject</button>
                                  <button name="decision" value="delete" className="small danger">Delete</button>
                                </div>
                              </form>
                            </details>
                          </div>
                        ) : <span className="muted small">Not uploaded</span>}
                        <form id={uf} action={uploadDocumentForGuest} className="doc-up one" style={{ marginTop: 6 }}>
                          <Hid eventId={e.id} tab="documents" extra={{ guest_id: p.guest_id, doc_type: sl.key }} />
                          <select name="kind" aria-label={`Document ${sl.n} kind`} defaultValue={d?.kind || sl.kinds[0]}>{sl.kinds.map((k) => <option key={k}>{k}</option>)}</select>
                          <input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" aria-label={`Document ${sl.n} file`} required />
                          <input type="hidden" name="consent" value="on" />
                          <button className="small" style={{ marginTop: 0 }}>{d ? 'Replace' : 'Upload'}</button>
                        </form>
                      </td>
                    );
                  })}
                  <td className="ctr">
                    {p.docs.length ? (
                      <form action={setGuestChecked}>
                        <Hid eventId={e.id} tab="documents" extra={{ guest_id: p.guest_id, checked: allChecked ? '0' : '1' }} />
                        <AutoCheck checked={allChecked} label="Pre-check-in done" />
                      </form>
                    ) : <span className="muted">–</span>}
                  </td>
                  {canEmail ? (
                    <td className="ctr">
                      {p.email ? (
                        <form action={sendDocumentReminders}>
                          <Hid eventId={e.id} tab="documents" extra={{ guest_id: p.guest_id }} />
                          <button className="small secondary" style={{ marginTop: 0 }} title={`Email ${p.full_name || p.email} a reminder to upload their ID documents`}>Email</button>
                        </form>
                      ) : <span className="muted small">No email</span>}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 ? <div className="empty">{missingOnly ? 'Everyone has uploaded something.' : 'Nobody is on the Guests or Hosts list yet.'}</div> : null}
      </div>
    </EventFrame>
  );
}
