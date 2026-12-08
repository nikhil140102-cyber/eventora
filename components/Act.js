import { Check, Close, Mail, Pencil, Save, Trash } from '@/components/icons.js';

// Compact icon button for table rows. The word is kept (hidden visually) for screen readers and tooltips.
const KINDS = {
  save: [Save, 'Save', ''],
  edit: [Pencil, 'Edit (saves what you changed in this row)', ''],
  remove: [Trash, 'Remove', 'danger'],
  accept: [Check, 'Accept', ''],
  reject: [Close, 'Reject', 'secondary'],
  resend: [Mail, 'Resend login', 'secondary'],
  pick: [Check, 'Pick this one', 'secondary'],
  picked: [Check, 'Picked: click to undo', ''],
};

export default function Act({ k }) {
  const [Icon, label, variant] = KINDS[k];
  return (
    <button className={`small ib ${variant}`.trim()} title={label}>
      <Icon />
      <span className="sr">{label}</span>
    </button>
  );
}
