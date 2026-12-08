'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';

const MB = 1024 * 1024;
const fmtSize = (n) => (n >= MB ? `${(n / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// The Upload button opens a pop-up. In it the photographer picks the event the files belong to, then the file window opens.
// Files are sent one after another with a progress bar each, tagged with that event, then the gallery refreshes.
export default function MediaUploader({ events, defaultEventId = '', accept, maxPhotoMb, maxVideoMb }) {
  const router = useRouter();
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [eventId, setEventId] = useState(defaultEventId || (events.length === 1 ? events[0].id : ''));
  const [rows, setRows] = useState([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('');
  const [mounted, setMounted] = useState(false);
  // Once in the browser the pop-up moves out to the page body, so no card or animated page wrapper can hold it under the page.
  useEffect(() => { setMounted(true); }, []);

  const ev = events.find((x) => x.id === eventId);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !busy) close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  function close() { setOpen(false); setOver(false); setHint(''); setRows([]); }

  const patch = (i, p) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)));

  function send(file, i, id) {
    return new Promise((resolve) => {
      const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(file.name);
      if (file.size > (isVideo ? maxVideoMb : maxPhotoMb) * MB) { patch(i, { state: 'error', msg: `Too large (limit ${isVideo ? maxVideoMb : maxPhotoMb} MB).` }); return resolve(); }
      const fd = new FormData();
      fd.append('event_id', id); fd.append('taken_ms', String(file.lastModified || '')); fd.append('file', file);
      const x = new XMLHttpRequest();
      x.open('POST', '/api/media');
      x.upload.onprogress = (e) => { if (e.lengthComputable) patch(i, { pct: Math.round((e.loaded / e.total) * 100) }); };
      x.onload = () => {
        let body = {}; try { body = JSON.parse(x.responseText); } catch { /* not JSON */ }
        if (x.status === 200 && body.ok) patch(i, { state: 'done', pct: 100 }); else patch(i, { state: 'error', msg: body.error || `Upload failed (${x.status}).` });
        resolve();
      };
      x.onerror = () => { patch(i, { state: 'error', msg: 'The connection dropped. Try again.' }); resolve(); };
      patch(i, { state: 'up', pct: 0 });
      x.send(fd);
    });
  }

  async function run(files) {
    const list = [...files]; if (!list.length || busy) return;
    if (!eventId) { setHint('Choose the event first, then pick the files.'); return; }
    setHint('');
    const id = eventId; const title = ev?.title || '';
    const start = rows.length;
    setRows((r) => [...r, ...list.map((f) => ({ name: f.name, size: f.size, event: title, state: 'wait', pct: 0, msg: '' }))]);
    setBusy(true);
    for (let k = 0; k < list.length; k++) await send(list[k], start + k, id);
    setBusy(false);
    router.refresh();
  }

  const done = rows.filter((r) => r.state === 'done').length;
  return (
    <div className="card media-up">
      <div>
        <b>Add photos and videos</b>
        <div className="muted small">JPG, PNG, WebP, GIF, MP4, MOV or WebM. Photos up to {maxPhotoMb} MB, videos up to {maxVideoMb} MB. You choose the event before the files.</div>
      </div>
      <button type="button" className="media-up-btn" onClick={() => setOpen(true)}>Upload photos and videos</button>

      {open && mounted ? createPortal(
        <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
          <div className="modal media-pop" role="dialog" aria-modal="true" aria-label="Upload photos and videos">
            <div className="modal-head"><b>Upload photos and videos</b><button type="button" className="ib small secondary" aria-label="Close" disabled={busy} onClick={close}>×</button></div>

            <div className="modal-field">
              <label htmlFor="media-event">Which event are these for?</label>
              <select id="media-event" value={eventId} disabled={busy} onChange={(e) => { setEventId(e.target.value); setHint(''); }}>
                {events.length > 1 ? <option value="">Choose the event…</option> : null}
                {events.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select>
              <div className="muted small" style={{ marginTop: 6 }}>Only events that have the Pictures and videos module switched on are listed.</div>
            </div>

            <div
              className={`dropzone media-drop${over ? ' over' : ''}${eventId ? '' : ' off'}`}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); run(e.dataTransfer.files); }}
            >
              <b>{ev ? `Add to ${ev.title}` : 'Choose the event above to start'}</b>
              <p className="muted" style={{ margin: '6px 0 14px' }}>Drop the files here, or use the button to open the file window.</p>
              <input ref={input} type="file" accept={accept} multiple hidden onChange={(e) => { run(e.target.files); e.target.value = ''; }} />
              <button type="button" disabled={busy || !eventId} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : 'Choose photos and videos'}</button>
              {hint ? <p className="small media-hint" role="alert">{hint}</p> : null}
            </div>

            {rows.length ? (
              <div className="media-queue" aria-live="polite">
                <div className="muted small">{done} of {rows.length} uploaded{rows.some((r) => r.state === 'error') ? ', some did not upload' : ''}</div>
                {rows.map((r, i) => (
                  <div key={i} className={`media-q ${r.state}`}>
                    <span className="mq-name"><b>{r.name}</b><em>{r.event}</em></span><span className="muted small">{fmtSize(r.size)}</span>
                    <span className="mq-bar"><i style={{ width: `${r.state === 'error' ? 100 : r.pct}%` }} /></span>
                    <span className="small">{r.state === 'done' ? 'Done' : r.state === 'error' ? r.msg : r.state === 'up' ? `${r.pct}%` : 'Waiting'}</span>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="modal-actions"><button type="button" className="secondary" disabled={busy} onClick={close}>{rows.length ? 'Done' : 'Cancel'}</button></div>
          </div>
        </div>
      , document.body) : null}
    </div>
  );
}
