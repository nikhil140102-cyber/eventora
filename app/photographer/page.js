import { redirect } from 'next/navigation';
import Dash from '@/components/Dash.js';
import MediaUploader from '@/components/MediaUploader.js';
import { Alert, PageHead } from '@/components/ui.js';
import { requireUser } from '@/lib/auth.js';
import { db } from '@/lib/db.js';
import { eventScope, userPermissions, can, orgWide } from '@/lib/permissions.js';
import { fmtDay, fmtTime } from '@/lib/format.js';
import { ACCEPT, CHUNK_BYTES, MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, SORTS } from '@/lib/media.js';
import { deleteMedia } from '@/app/actions/media.js';

export const dynamic = 'force-dynamic';

const PAGE = 60;
const MAX_CHIPS = 6; // up to this many events get one button each; more than that get a drop-down menu instead
const short = (d, tz) => new Date(d).toLocaleString('en-IN', { timeZone: tz, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const size = (n) => (Number(n) >= 1048576 ? `${(Number(n) / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(Number(n) / 1024))} KB`);

// The photographer's page: upload photos and videos for an event, and browse them by the date they were taken or uploaded.
export default async function PhotographerPage({ searchParams }) {
  const user = await requireUser();
  if (!(await userPermissions(user.id)).has('photo.upload')) redirect('/forbidden');
  const sp = await searchParams;
  const scope = await eventScope(user.id, 'photo.upload');
  // Only events that have the Pictures and videos module switched on (event > Setup > Modules) are offered, for uploading and for filtering.
  const assigned = scope === 'all'
    ? await db.rows('select id, slug, title, timezone from events where deleted_at is null order by starts_at desc nulls last')
    : await db.rows('select id, slug, title, timezone from events where deleted_at is null and id = any($1::uuid[]) order by starts_at desc nulls last', [scope]);
  const moduleOn = new Set((await db.rows(`select event_id from event_features where feature_key = 'media' and enabled and event_id = any($1::uuid[])`, [assigned.map((x) => x.id)])).map((r) => r.event_id));
  const events = assigned.filter((x) => moduleOn.has(x.id));
  const canSetup = await orgWide(user.id, 'event.edit');
  // The event filter: one event's slug, or "all" for every event this person can upload to (the default when there are several).
  const picked = events.find((x) => x.slug === sp.event);
  const ev = picked || (events.length === 1 ? events[0] : null);
  const filter = ev ? ev.slug : 'all';
  const sort = SORTS[sp.sort] ? sp.sort : 'taken_desc';
  const type = ['photo', 'video'].includes(sp.type) ? sp.type : 'all';
  const limit = Math.min(Math.max(Number(sp.limit) || PAGE, PAGE), 2000);

  let items = []; let totals = { photos: 0, videos: 0, bytes: 0 }; const counts = {};
  if (events.length) {
    const ids = ev ? [ev.id] : events.map((x) => x.id);
    const { col, dir } = SORTS[sort];
    items = await db.rows(
      `select m.id, m.event_id, m.kind, m.file_name, m.size_bytes, m.taken_at, m.taken_source, m.uploaded_at, m.uploader_id, m.width, m.height, (m.thumb is not null) as has_thumb,
              u.full_name as by, e.title as event_title, e.timezone as tz
         from event_media m join events e on e.id = m.event_id left join users u on u.id = m.uploader_id
        where m.event_id = any($1::uuid[]) and ($2 = 'all' or m.kind = $2)
        order by m.${col} ${dir}, m.id limit ${limit + 1}`,
      [ids, type]
    );
    for (const r of await db.rows('select event_id, count(*)::int as n from event_media where event_id = any($1::uuid[]) group by event_id', [events.map((x) => x.id)])) counts[r.event_id] = r.n;
    totals = await db.one(`select count(*) filter (where kind = 'photo')::int as photos, count(*) filter (where kind = 'video')::int as videos, coalesce(sum(size_bytes), 0)::bigint as bytes from event_media where event_id = any($1::uuid[])`, [ids]);
  }
  const more = items.length > limit; if (more) items = items.slice(0, limit);
  const editable = new Set();
  for (const x of events) if (await can(user.id, 'event.edit', x.id)) editable.add(x.id);
  const byUploaded = sort.startsWith('uploaded');
  const groups = [];
  for (const m of items) {
    const label = fmtDay(byUploaded ? m.uploaded_at : m.taken_at, m.tz || 'Asia/Kolkata');
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(m); else groups.push({ label, items: [m] });
  }
  const here = (extra = {}) => `/photographer?${new URLSearchParams({ event: filter, sort, ...(type !== 'all' ? { type } : {}), ...extra }).toString()}`;
  const allCount = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <Dash active="photographer">
      <PageHead title="Photo wall" sub="Upload photos and videos to an event, filter them event by event, and sort them by the date they were taken or uploaded." />
      <Alert error={sp.error} notice={sp.notice} />
      {!events.length ? (
        <div className="card"><div className="empty">
          {assigned.length
            ? <>None of the events has the <b>Pictures and videos</b> module switched on yet. {canSetup
                ? <>Switch it on in an event&apos;s Setup (Modules) and the event will appear here for uploading and filtering. {assigned.length <= 6 ? assigned.map((x, i) => <span key={x.id}>{i ? ', ' : ''}<a href={`/admin/events/${x.slug}/setup`}>{x.title}</a></span>) : <a href="/admin/events">Open the events</a>}</>
                : 'Ask the event team to switch it on in an event\'s Setup, and the event will appear here for uploading and filtering.'}</>
            : 'There are no events yet. Once the event team creates one and switches on its Pictures and videos module, it will appear here.'}
        </div></div>
      ) : (
        <>
          <MediaUploader key={filter} events={events.map((x) => ({ id: x.id, title: x.title }))} defaultEventId={ev?.id || ''} accept={ACCEPT} maxPhotoMb={MAX_PHOTO_BYTES / 1048576} maxVideoMb={MAX_VIDEO_BYTES / 1048576} chunkBytes={CHUNK_BYTES} />
          {events.length <= MAX_CHIPS ? (
            <nav className="media-events" aria-label="Filter by event">
              {events.length > 1 ? <a className={`media-ev${filter === 'all' ? ' on' : ''}`} href={here({ event: 'all' })} aria-current={filter === 'all' ? 'true' : undefined}>All events <span>{allCount}</span></a> : null}
              {events.map((x) => (
                <a key={x.id} className={`media-ev${filter === x.slug ? ' on' : ''}`} href={here({ event: x.slug })} aria-current={filter === x.slug ? 'true' : undefined}>{x.title} <span>{counts[x.id] || 0}</span></a>
              ))}
            </nav>
          ) : null}
          <div className="card tight">
            <form method="get" action="/photographer" className="toolbar media-bar">
              {events.length <= MAX_CHIPS ? <input type="hidden" name="event" value={filter} /> : (
                <label className="inline">Event <select name="event" defaultValue={filter}>
                  <option value="all">All events ({allCount})</option>
                  {events.map((x) => <option key={x.id} value={x.slug}>{x.title} ({counts[x.id] || 0})</option>)}
                </select></label>
              )}
              {events.length <= MAX_CHIPS ? <b>{ev ? ev.title : 'All events'}</b> : null}
              <label className="inline">Sort <select name="sort" defaultValue={sort}>{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
              <label className="inline">Show <select name="type" defaultValue={type}><option value="all">Photos and videos</option><option value="photo">Photos only</option><option value="video">Videos only</option></select></label>
              <button className="small secondary" style={{ marginTop: 0 }}>Apply</button>
              <span className="muted small" style={{ marginLeft: 'auto' }}>{totals.photos} photo{totals.photos === 1 ? '' : 's'} · {totals.videos} video{totals.videos === 1 ? '' : 's'} · {size(totals.bytes)}</span>
            </form>
          </div>
          {groups.length === 0 ? (
            <div className="card"><div className="empty">{type === 'all' ? (ev ? `No photos or videos for ${ev.title} yet. Upload the first ones above.` : 'No photos or videos yet. Upload the first ones above.') : 'Nothing of that kind yet.'}</div></div>
          ) : groups.map((g) => (
            <section key={g.label} className="media-day">
              <h3>{g.label} <span className="muted small">{g.items.length} item{g.items.length === 1 ? '' : 's'}</span></h3>
              <div className="media-grid">
                {g.items.map((m) => (
                  <figure key={m.id} className="media-tile" data-kind={m.kind}>
                    <a href={`/media/${m.id}`} target="_blank" rel="noopener" className="media-thumb" title={m.file_name}>
                      {m.kind === 'video'
                        ? <><video src={`/media/${m.id}#t=0.1`} preload="metadata" muted playsInline /><span className="media-play" aria-hidden="true">▶</span></>
                        : <img src={m.has_thumb ? `/media/${m.id}?thumb=1` : `/media/${m.id}`} alt={m.file_name} loading="lazy" />}
                    </a>
                    <figcaption>
                      {!ev ? <span className="media-evtag" title={m.event_title}>{m.event_title}</span> : null}
                      <span className="small"><b>{byUploaded ? 'Uploaded' : 'Taken'}</b> {fmtTime(byUploaded ? m.uploaded_at : m.taken_at, m.tz)}</span>
                      <span className="muted small">{byUploaded ? `Taken ${short(m.taken_at, m.tz)}` : `Uploaded ${short(m.uploaded_at, m.tz)}`}{!byUploaded && m.taken_source === 'upload' ? ' (no date on the file)' : ''}</span>
                      <span className="muted small">{m.kind === 'video' ? 'Video' : 'Photo'} · {size(m.size_bytes)}{m.by ? ` · ${m.by}` : ''}</span>
                      {(m.uploader_id === user.id || editable.has(m.event_id)) ? (
                        <form action={deleteMedia}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="event" value={filter} /><input type="hidden" name="sort" value={sort} /><input type="hidden" name="type" value={type === 'all' ? '' : type} />
                          <button className="small danger" data-confirm="Remove this file? This cannot be undone.">Remove</button></form>
                      ) : null}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          ))}
          {more ? <p><a className="btn secondary" href={here({ limit: limit + PAGE })}>Show more</a></p> : null}
        </>
      )}
    </Dash>
  );
}
