'use client';
import { useState } from 'react';

// Day cards and type chips that filter the itinerary. The rows arrive already drawn by the server (`node`), so this only shows and hides them.
export default function ItineraryBoard({ days, rows, types }) {
  const [day, setDay] = useState('all');
  const [type, setType] = useState('all');
  const visible = (r) => (day === 'all' || r.day === day) && (type === 'all' || r.type === type);
  return (
    <div className="pt-board">
      {days.length > 1 ? (
        <div className="pt-days" role="tablist" aria-label="Day">
          <button type="button" role="tab" aria-selected={day === 'all'} className={`pt-day${day === 'all' ? ' on' : ''}`} onClick={() => setDay('all')}><b>All days</b><small>{rows.length} items</small></button>
          {days.map((d) => (
            <button key={d.key} type="button" role="tab" aria-selected={day === d.key} className={`pt-day${day === d.key ? ' on' : ''}`} onClick={() => setDay(d.key)}><b>{d.short}</b><small>{d.count} {d.count === 1 ? 'item' : 'items'}</small></button>
          ))}
        </div>
      ) : null}
      {types.length > 1 ? (
        <div className="pt-chipsrow" role="group" aria-label="Type">
          <button type="button" className={`pt-fchip${type === 'all' ? ' on' : ''}`} aria-pressed={type === 'all'} onClick={() => setType('all')}>All</button>
          {types.map((t) => (
            <button key={t.key} type="button" className={`pt-fchip${type === t.key ? ' on' : ''}`} aria-pressed={type === t.key} onClick={() => setType(t.key)}><i className={`pt-d pt-${t.tone}`} />{t.label}</button>
          ))}
        </div>
      ) : null}
      {days.map((d) => {
        const mine = rows.filter((r) => r.day === d.key && visible(r));
        if (!mine.length) return null;
        return (
          <section key={d.key} className="pt-dayblock" id={`day-${d.key}`}>
            <div className="pt-dayh"><b>{d.label}</b></div>
            <div className="pt-tl pt-tl-big">{mine.map((r) => <div key={r.id} className="pt-tlrow">{r.node}</div>)}</div>
          </section>
        );
      })}
      {rows.filter(visible).length === 0 ? <p className="pt-empty">Nothing matches that filter.</p> : null}
    </div>
  );
}
