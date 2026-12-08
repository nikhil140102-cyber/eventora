'use client';
import { useState } from 'react';

// A password box with an eye button to show or hide what is typed.
export default function PasswordField({ id, name, autoComplete, required = true, minLength, autoFocus }) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw">
      <input id={id} name={name} type={show ? 'text' : 'password'} required={required} minLength={minLength} autoComplete={autoComplete} autoFocus={autoFocus} />
      <button type="button" className="pw-eye" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} title={show ? 'Hide password' : 'Show password'}>
        {show ? (
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 3l18 18" /><path d="M10.6 6.1A10.9 10.9 0 0 1 12 6c5.5 0 9 6 9 6a16.6 16.6 0 0 1-3.2 3.8" /><path d="M6.6 6.6A16.5 16.5 0 0 0 3 12s3.5 6 9 6c1.5 0 2.9-.4 4.1-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" /><circle cx="12" cy="12" r="3" />
          </svg>
        )}
      </button>
    </div>
  );
}
