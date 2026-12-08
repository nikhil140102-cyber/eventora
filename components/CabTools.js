'use client';
import { useState } from 'react';

// Copy the cab list (to paste into a message or sheet) and print it. The text is built on the server.
export default function CabTools({ text, csvHref }) {
  const [done, setDone] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone('Copied');
    } catch {
      setDone('Copy is not available here. Select the table and copy it.');
    }
    setTimeout(() => setDone(''), 2500);
  };
  return (
    <span className="row no-print" style={{ gap: 8 }}>
      <button type="button" className="small secondary" style={{ marginTop: 0 }} onClick={copy}>Copy list</button>
      <button type="button" className="small secondary" style={{ marginTop: 0 }} onClick={() => window.print()}>Print</button>
      <a className="btn small secondary" href={csvHref}>Download CSV</a>
      <span className="muted small" role="status">{done}</span>
    </span>
  );
}
