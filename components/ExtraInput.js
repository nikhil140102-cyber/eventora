import { inputName, optionList } from '@/lib/formfields.js';

// One box for an extra registration question, inside a table row (form="row-form-id") or an add form.
export default function ExtraInput({ f, value = '', form, id, disabled = false }) {
  const name = inputName(f);
  const common = { id, name, form, disabled, 'aria-label': f.label };
  if (f.kind === 'yesno') return <input {...common} type="checkbox" defaultChecked={value === 'Yes'} />;
  if (f.kind === 'choice') {
    const opts = optionList(f);
    return (
      <select {...common} defaultValue={value}>
        <option value="">Not answered</option>
        {value && !opts.includes(value) ? <option value={value}>{value}</option> : null}
        {opts.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  const type = { number: 'number', date: 'date' }[f.kind] || 'text';
  return <input {...common} type={type} defaultValue={value} maxLength={300} {...(f.kind === 'number' ? { step: 'any' } : {})} />;
}
