import Link from 'next/link';

const ROW = { gap: 10, flexWrap: 'wrap', alignItems: 'center' };

// The filter strip above each Itinerary list (Schedule, Cab, Flight, Stay and hotel, Meals): a GET form, so every filter sits in the page address,
// and the download buttons carry the same address to the file. Nothing here changes any data.
//   checks  { label, name, options: [{ value, label }], selected: [] }   toggles, any number
//   fields  [{ kind: 'date' | 'select' | 'text', id, name, label, value, options?, placeholder? }]
//   picks   [{ label, href }]   one-click filters ("Quick pick for a vendor")
//   downloads [{ label, href, primary }]
export default function FilterBar({ idp = 'f', hidden = {}, checks = null, fields = [], picks = [], pickLabel = 'Quick pick for a vendor:', active = false, clearHref, count = '', downloads = [], note = '' }) {
  return (
    <form method="get" className="it-filter" style={{ padding: '12px 20px', borderBottom: '1px solid var(--line)', display: 'grid', gap: 12 }}>
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {checks ? (
        <div className="row" style={{ ...ROW, alignItems: 'center' }}>
          <b className="small">{checks.label || 'Show'}</b>
          {checks.options.map((o) => <label key={o.value} className="tog small"><input type="checkbox" name={checks.name} value={o.value} defaultChecked={checks.selected.includes(o.value)} /><i /> {o.label || o.value}</label>)}
        </div>
      ) : null}
      <div className="row" style={ROW}>
        {fields.map((f) => {
          const id = `${idp}-${f.id || f.name}`;
          if (f.kind === 'text') return <input key={f.name} className="search" name={f.name} defaultValue={f.value} placeholder={f.placeholder} aria-label={f.label} style={{ minWidth: 270, maxWidth: 320 }} />;
          return (
            <span key={f.name} className="row" style={{ gap: 6, alignItems: 'center' }}>
              <label className="small" htmlFor={id}>{f.label}</label>
              {f.kind === 'select'
                ? <select id={id} name={f.name} defaultValue={f.value} style={{ width: 'auto' }}>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                : <input id={id} name={f.name} type="date" defaultValue={f.value} style={{ width: 'auto' }} />}
            </span>
          );
        })}
        <button className="secondary small" style={{ marginTop: 0 }}>Apply</button>
        {active ? <Link className="btn secondary small" style={{ marginTop: 0 }} href={clearHref}>Clear filters</Link> : null}
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {picks.length ? <span className="muted small">{pickLabel}</span> : null}
        {picks.map((p) => <Link key={p.label} className="chip-link" href={p.href}>{p.label}</Link>)}
        <span style={{ marginLeft: 'auto' }} className="row">
          <span className="muted small">{count}</span>
          {downloads.map((d) => <a key={d.label} className={d.primary ? 'btn small' : 'btn secondary small'} style={{ marginTop: 0 }} href={d.href} download>{d.label}</a>)}
        </span>
      </div>
      {note ? <div className="muted xs">{note}</div> : null}
    </form>
  );
}
