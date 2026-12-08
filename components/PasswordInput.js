'use client';
import { useState } from 'react';

// A password box for the event team (add forms). The text stays visible so it can be read out or copied; "Random" fills it with a
// fresh password that has no look-alike characters. Nothing is sent until the form is submitted.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
function make(len = 10) {
  const out = [];
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  buf.forEach((n) => out.push(ALPHABET[n % ALPHABET.length]));
  return out.join('');
}

export default function PasswordInput({ id = 'pw', name = 'password', placeholder = 'Leave empty to email a temporary one' }) {
  const [v, setV] = useState('');
  return (
    <div className="pw-input">
      <input id={id} name={name} type="text" value={v} onChange={(e) => setV(e.target.value)} minLength={8} autoComplete="off" spellCheck={false} placeholder={placeholder} />
      <button type="button" className="small secondary" onClick={() => setV(make())}>Random</button>
    </div>
  );
}
