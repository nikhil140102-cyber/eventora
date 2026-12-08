'use client';
import { useState } from 'react';

// The guest list as cards with a search box.
export default function GuestFilter({ people }) {
  const [q, setQ] = useState('');
  const shown = people.filter((p) => `${p.name} ${p.company}`.toLowerCase().includes(q.trim().toLowerCase()));
  const ini = (n) => String(n).trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div>
      <input className="pt-search" type="search" placeholder="Search by name or company" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the guest list" />
      <div className="pt-people">
        {shown.map((p, i) => (
          <div key={i} className="pt-person"><span className="pt-hav">{ini(p.name)}</span><div><b>{p.name}</b>{p.company ? <small>{p.company}</small> : null}</div></div>
        ))}
      </div>
      {shown.length === 0 ? <p className="pt-empty">No one matches that search.</p> : null}
    </div>
  );
}
