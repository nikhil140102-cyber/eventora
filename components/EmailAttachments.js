'use client';

import { useEffect, useRef, useState } from 'react';

const MB = 1024 * 1024;
const sizeText = (n) => (n >= MB ? `${(n / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// "Attach files" for the Email tab. Each file is uploaded as soon as it is chosen (a file bigger than one piece goes up in pieces of 3 MB, so it stays under a host's
// request limit); the form then carries only the ids of the finished files, as hidden attachment_id fields. The send buttons wait while a file is still going up.
export default function EmailAttachments({ eventId, accept, maxFiles, maxFileMb, maxTotalMb, chunkBytes = 3 * MB }) {
  const input = useRef(null);
  const box = useRef(null);
  const [rows, setRows] = useState([]);
  const [note, setNote] = useState('');
  const busyRef = useRef(false);
  const busy = rows.some((r) => r.state === 'up');
  busyRef.current = busy;

  // While a file is on its way, the form cannot be sent.
  useEffect(() => {
    const form = box.current?.closest('form');
    if (!form) return undefined;
    const stop = (e) => { if (busyRef.current) { e.preventDefault(); e.stopPropagation(); setNote('Wait until the files have finished uploading, then send.'); } };
    form.addEventListener('submit', stop, true);
    return () => form.removeEventListener('submit', stop, true);
  }, []);

  const patch = (key, p) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.floor(Math.random() * 16); return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = (fd, onLoaded) => new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/email-attachments');
    if (onLoaded) x.upload.onprogress = (e) => { if (e.lengthComputable) onLoaded(e.loaded); };
    x.onload = () => { let body = {}; try { body = JSON.parse(x.responseText); } catch { /* not JSON */ } resolve({ status: x.status, body }); };
    x.onerror = () => resolve({ status: 0, body: {} });
    x.send(fd);
  });

  async function upload(file, key) {
    const total = Math.max(1, Math.ceil(file.size / chunkBytes));
    const uploadId = total > 1 ? newId() : '';
    let last = { status: 0, body: {} };
    for (let k = 0; k < total; k++) {
      const from = k * chunkBytes; const piece = total > 1 ? file.slice(from, Math.min(file.size, from + chunkBytes)) : file;
      for (let attempt = 0; attempt < 3; attempt++) {
        const fd = new FormData();
        fd.append('event_id', eventId); fd.append('file_name', file.name);
        if (total > 1) { fd.append('upload_id', uploadId); fd.append('chunk_index', String(k)); fd.append('chunk_total', String(total)); fd.append('file_size', String(file.size)); }
        fd.append('file', piece, file.name);
        last = await post(fd, (loaded) => patch(key, { pct: Math.min(99, Math.round(((from + loaded) / file.size) * 100)) }));
        if (last.status === 200 && last.body.ok) break;
        if (last.status !== 0 && last.status < 500 && last.status !== 408 && last.status !== 429) break;
        await wait(900 * (attempt + 1));
      }
      if (!(last.status === 200 && last.body.ok)) break;
    }
    if (last.status === 200 && last.body.ok && last.body.id) patch(key, { state: 'done', pct: 100, id: last.body.id });
    else patch(key, { state: 'error', msg: last.status === 0 ? 'The connection dropped. Try again.' : last.body.error || `Upload failed (${last.status}).` });
  }

  async function add(files) {
    const list = [...files];
    if (!list.length) return;
    setNote('');
    const have = rows.filter((r) => r.state !== 'error').length;
    const used = rows.filter((r) => r.state !== 'error').reduce((n, r) => n + r.size, 0);
    let count = have; let bytes = used;
    const fresh = [];
    for (const f of list) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      let problem = '';
      if (count >= maxFiles) problem = `At most ${maxFiles} files.`;
      else if (f.size > maxFileMb * MB) problem = `Too large (limit ${maxFileMb} MB each).`;
      else if (bytes + f.size > maxTotalMb * MB) problem = `Over ${maxTotalMb} MB in all.`;
      if (problem) fresh.push({ key, name: f.name, size: f.size, state: 'error', pct: 0, msg: problem, file: null });
      else { count++; bytes += f.size; fresh.push({ key, name: f.name, size: f.size, state: 'up', pct: 0, msg: '', file: f }); }
    }
    setRows((r) => [...r, ...fresh.map(({ file, ...x }) => x)]);
    for (const x of fresh) if (x.file) await upload(x.file, x.key);
  }

  const remove = (key) => setRows((r) => r.filter((x) => x.key !== key));
  const total = rows.filter((r) => r.state === 'done').reduce((n, r) => n + r.size, 0);

  return (
    <div className="attach-box" ref={box}>
      <label htmlFor="attach-input">Attachments <span className="muted small">(optional)</span></label>
      <div className="row" style={{ alignItems: 'center', gap: 10 }}>
        <input id="attach-input" ref={input} type="file" accept={accept} multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        <button type="button" className="secondary small" style={{ marginTop: 0 }} onClick={() => input.current?.click()}>Attach files</button>
        <span className="muted small">Up to {maxFiles} files, {maxFileMb} MB each and {maxTotalMb} MB in all. Everyone who gets the email gets the same files.</span>
      </div>
      {rows.length ? (
        <ul className="attach-list" aria-live="polite">
          {rows.map((r) => (
            <li key={r.key} className={`attach-row ${r.state}`}>
              {r.state === 'done' ? <input type="hidden" name="attachment_id" value={r.id} /> : null}
              <span className="attach-name"><b>{r.name}</b><small>{sizeText(r.size)}</small></span>
              <span className="attach-state small">{r.state === 'done' ? 'Attached' : r.state === 'error' ? r.msg : `Uploading ${r.pct}%`}</span>
              <button type="button" className="ib small secondary" aria-label={`Remove ${r.name}`} onClick={() => remove(r.key)}>×</button>
            </li>
          ))}
        </ul>
      ) : null}
      {rows.some((r) => r.state === 'done') ? <p className="muted small" style={{ margin: '4px 0 0' }}>{rows.filter((r) => r.state === 'done').length} attached, {sizeText(total)} in all.</p> : null}
      {note ? <p className="small attach-note" role="alert">{note}</p> : null}
    </div>
  );
}
