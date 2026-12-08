'use client';
import { useState } from 'react';
import Ico from './Ico.js';

// Copies a value (a PNR, a phone number, a confirmation code) and says so for two seconds.
export default function CopyBtn({ value, label = 'Copy', className = 'pt-copy', icon = true }) {
  const [done, setDone] = useState(false);
  const click = async () => {
    try {
      await navigator.clipboard.writeText(String(value));
    } catch {
      // Older browsers: fall back to selecting a temporary field.
      const t = document.createElement('textarea');
      t.value = String(value);
      document.body.appendChild(t);
      t.select();
      try { document.execCommand('copy'); } catch { /* nothing more to try */ }
      t.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  };
  return (
    <button type="button" className={className} onClick={click} aria-label={`${label} ${value}`}>
      {icon ? <Ico n={done ? 'check' : 'copy'} size={15} sw={2} /> : null} {done ? 'Copied' : label}
    </button>
  );
}
