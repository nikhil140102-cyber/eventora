'use client';

import { useEffect, useState } from 'react';

// Poll results that refresh every 3 seconds while the poll is open.
export default function LiveResults({ pollId, initial }) {
  const [data, setData] = useState(initial);

  useEffect(() => {
    if (data.status !== 'open') return undefined;
    let stop = false;
    async function tick() {
      try {
        const res = await fetch(`/api/polls/${pollId}/results`, { cache: 'no-store' });
        if (res.ok && !stop) setData(await res.json());
      } catch {
        /* keep the last numbers */
      }
    }
    const id = setInterval(tick, 3000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [pollId, data.status]);

  const total = data.options.reduce((sum, o) => sum + o.votes, 0);
  return (
    <div className="results">
      {data.options.map((o) => {
        const pct = total ? Math.round((o.votes * 100) / total) : 0;
        return (
          <div key={o.id} className="bar">
            <div className="fill" style={{ width: `${pct}%` }} />
            <span>{o.label}</span>
            <b>
              {o.votes} · {pct}%
            </b>
          </div>
        );
      })}
      <p className="muted small">
        {total} vote{total === 1 ? '' : 's'} · {data.status === 'open' ? 'updating live' : 'poll closed'}
      </p>
    </div>
  );
}
