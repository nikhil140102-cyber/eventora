import { inputName, optionList, widthOf, DEFAULT_ACCEPT } from '@/lib/formfields.js';

const AUTO = { full_name: 'name', email: 'email', phone: 'tel', company: 'organization', job_title: 'organization-title' };

// One question of the registration form. Used by the public page and by the preview in the Public page tab.
function Field({ f, pre }) {
  const id = `${pre}${f.field_key}`;
  const name = inputName(f);
  const must = f.required || f.field_key === 'full_name' || f.field_key === 'email';
  const auto = AUTO[f.field_key];
  const label = (
    <label htmlFor={id}>{f.label}{!must && f.kind !== 'yesno' ? <span className="rf-opt"> (optional)</span> : null}</label>
  );
  const help = f.help ? <p className="rf-help">{f.help}</p> : null;
  const w = `rf-w${widthOf(f)}`;
  if (f.kind === 'yesno') {
    return (
      <div className={`rf-row rf-check ${w}`}>
        <label className="tog-row" htmlFor={id}><input id={id} name={name} type="checkbox" required={must} /> <span>{f.label}{must ? '' : <span className="rf-opt"> (optional)</span>}</span></label>
        {help}
      </div>
    );
  }
  let control;
  if (f.kind === 'longtext') control = <textarea id={id} name={name} rows={3} maxLength={1000} required={must} />;
  else if (f.kind === 'choice') {
    control = (
      <select id={id} name={name} required={must} defaultValue="">
        <option value="" disabled={must}>Choose…</option>
        {optionList(f).map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  } else {
    const type = { email: 'email', phone: 'tel', number: 'number', date: 'date' }[f.kind] || 'text';
    control = <input id={id} name={name} type={type} required={must} autoComplete={auto} maxLength={300} {...(f.kind === 'number' ? { step: 'any' } : {})} />;
  }
  return <div className={`rf-row ${w}`}>{label}{control}{help}</div>;
}

// The questions a guest answers, in the order the event manager chose. Each question takes 100%, 50% or 25% of the row (the manager picks);
// they fill the row from the left and wrap to the next row when it is full. A section heading always takes a whole row.
export default function RegFields({ fields, pre = 'rf_', preview = false }) {
  const shown = fields.filter((f) => f.enabled || f.field_key === 'full_name' || f.field_key === 'email');
  const out = shown.map((f) => (f.kind === 'section'
    ? <div key={f.field_key} className="rf-sec" role="group" aria-label={f.label}><h3>{f.label}</h3>{f.help ? <p>{f.help}</p> : null}</div>
    : <Field key={f.field_key} f={f} pre={pre} />));
  return <fieldset className={preview ? 'rf-set rf-preview' : 'rf-set'}><div className="rf-grid">{out}</div></fieldset>;
}

// The tick box at the end of the form (when the event manager switched it on): the text they wrote, and an optional link to read more.
export function AcceptBox({ settings, pre = 'rf_' }) {
  if (!settings?.accept_on) return null;
  const id = `${pre}accepted`;
  return (
    <div className="rf-accept">
      <label className="tog-row" htmlFor={id}>
        <input id={id} name="accepted" type="checkbox" required />
        <span>{settings.accept_text || DEFAULT_ACCEPT}{settings.accept_url ? <> <a href={settings.accept_url} target="_blank" rel="noopener noreferrer">Read more</a></> : null}</span>
      </label>
    </div>
  );
}
