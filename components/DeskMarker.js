'use client';

import { useRef, useState } from 'react';

// Draw the boxes the registration desk is allowed to see: the face (needed) and, if wanted, the strip with the printed name.
// The boxes are kept as fractions of the picture, so they stay right whatever size the picture is shown at.
const clamp = (n) => Math.max(0, Math.min(1, n));

export default function DeskMarker({ id, src, face0, name0, save }) {
  const stage = useRef(null);
  const [mode, setMode] = useState('face');
  const [face, setFace] = useState(face0 || null);
  const [name, setName] = useState(name0 || null);
  const [drag, setDrag] = useState(null); // { from: {x,y}, box }

  const at = (e) => {
    const r = stage.current.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const boxOf = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  const down = (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); const p = at(e); setDrag({ from: p, box: boxOf(p, p) }); };
  const move = (e) => { if (drag) setDrag({ from: drag.from, box: boxOf(drag.from, at(e)) }); };
  const up = () => {
    if (!drag) return;
    const b = drag.box;
    if (b.w > 0.02 && b.h > 0.02) (mode === 'face' ? setFace : setName)(b);
    setDrag(null);
  };
  const css = (b, kind) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
  const shown = drag ? drag.box : null;

  return (
    <form action={save}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="face" value={face ? JSON.stringify(face) : ''} />
      <input type="hidden" name="name" value={name ? JSON.stringify(name) : ''} />
      <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <button type="button" className={`small ${mode === 'face' ? '' : 'secondary'}`} style={{ marginTop: 0 }} onClick={() => setMode('face')}>1. Draw the face</button>
        <button type="button" className={`small ${mode === 'name' ? '' : 'secondary'}`} style={{ marginTop: 0 }} onClick={() => setMode('name')}>2. Draw the printed name (optional)</button>
        {name ? <button type="button" className="small secondary" style={{ marginTop: 0 }} onClick={() => setName(null)}>Remove the name strip</button> : null}
        {face ? <button type="button" className="small secondary" style={{ marginTop: 0 }} onClick={() => setFace(null)}>Clear the face box</button> : null}
      </div>
      <p className="muted small" style={{ margin: '0 0 8px' }}>Press and drag on the picture to draw a box. Currently drawing: <b>{mode === 'face' ? 'the face' : 'the printed name'}</b>. Keep the boxes tight: the desk sees nothing outside them.</p>
      <div className="mark-stage" ref={stage} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="The document as uploaded" draggable={false} />
        {face ? <div className="mark-box face" style={css(face)}><span>Face</span></div> : null}
        {name ? <div className="mark-box name" style={css(name)}><span>Name</span></div> : null}
        {shown ? <div className={`mark-box ${mode} live`} style={css(shown)} /> : null}
      </div>
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <button disabled={!face} style={{ marginTop: 0 }}>Save for the registration desk</button>
        {!face ? <span className="muted small">Draw the face first.</span> : null}
      </div>
    </form>
  );
}
