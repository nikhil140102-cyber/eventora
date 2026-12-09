import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import Dash from '@/components/Dash.js';
import DeskMarker from '@/components/DeskMarker.js';
import { Alert, PageHead } from '@/components/ui.js';
import { saveDeskView, searchDeskFace } from '@/app/actions/documents.js';
import { requireUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { isUuid } from '@/lib/format.js';
import { docLabel, isPhotoId } from '@/lib/docstore.js';
import { cleanFace, cleanName, isImageMime } from '@/lib/deskview.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Where the event team and hotel reception choose what the registration desk is shown of one ID document: the face, and optionally the printed name.
export default async function MarkDocument({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  if (!isUuid(id)) notFound();
  const d = await db.one(
    `select d.*, e.slug, e.title as event_title, g.full_name from guest_documents d join events e on e.id = d.event_id left join guests g on g.id = d.guest_id where d.id = $1`,
    [id]
  );
  if (!d) notFound();
  const review = await can(user.id, 'document.review', d.event_id);
  if (!review && !(await can(user.id, 'document.original', d.event_id))) redirect('/forbidden');
  const back = review ? `/admin/events/${d.slug}/documents` : `/reception/${d.slug}`;
  const ok = isImageMime(d.mime) && isPhotoId(d);
  const face = cleanFace(d.desk_face);
  const name = cleanName(d.desk_name);
  const how = d.desk_source === 'manual' ? 'Marked by hand' : d.desk_source === 'auto' ? 'Found by the server' : d.desk_checked_at ? 'No face was found' : 'Not looked at yet';
  return (
    <Dash active="documents">
      <PageHead crumb={<><Link href={back}>{review ? 'Documents' : 'Hotel reception'}</Link> / {d.event_title}</>} title={`${d.full_name || 'Guest'}: ${docLabel(d)}`} sub="Choose what stays clear for the registration desk: the face, and optionally the printed name. The desk sees the rest of the document blurred beyond reading, never as uploaded." />
      <Alert error={sp.error} notice={sp.notice} />
      {!ok ? (
        <div className="card flat"><p>{!isPhotoId(d) ? 'This kind of document has no photo, so the registration desk never sees it.' : 'This file is a PDF, which cannot be cut. Ask the guest (or upload for them) a photo or scan as JPG or PNG to give the desk a face to match. Hotel reception still opens the PDF as uploaded.'}</p></div>
      ) : (
        <div className="grid wide-narrow">
          <div className="card flat">
            <DeskMarker id={d.id} src={`/documents/${d.id}`} face0={face} name0={name} save={saveDeskView} />
          </div>
          <div className="card flat">
            <h2>What the desk sees</h2>
            <p className="muted small">Status: {how}.</p>
            {face ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/documents/${d.id}/desk?part=card&v=${encodeURIComponent(String(d.desk_checked_at || ''))}`} alt="The blurred card as the desk sees it" style={{ display: 'block', maxWidth: '100%', maxHeight: 300, marginBottom: 8, borderRadius: 10, border: '1px solid var(--line)' }} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/documents/${d.id}/desk?part=face&v=${encodeURIComponent(String(d.desk_checked_at || ''))}`} alt="The face as the desk sees it" style={{ maxWidth: '100%', maxHeight: 280, borderRadius: 10, border: '1px solid var(--line)' }} />
                {name ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/documents/${d.id}/desk?part=name&v=${encodeURIComponent(String(d.desk_checked_at || ''))}`} alt="The printed name as the desk sees it" style={{ display: 'block', maxWidth: '100%', marginTop: 8, borderRadius: 8, border: '1px solid var(--line)' }} />
                ) : <p className="muted small">The desk also sees the name the guest registered with.</p>}
              </>
            ) : <p>Nothing yet. Until a face is set, the desk cannot show anything for this guest and checks them in with a note.</p>}
            <form action={searchDeskFace} style={{ marginTop: 12 }}>
              <input type="hidden" name="id" value={d.id} />
              <button className="small secondary" style={{ marginTop: 0 }}>Look for the face again</button>
              <p className="muted small" style={{ marginTop: 6 }}>This throws away what is marked and lets the server search again.</p>
            </form>
          </div>
        </div>
      )}
    </Dash>
  );
}
