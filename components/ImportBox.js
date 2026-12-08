import { Hid } from '@/components/EventFrame.js';
import { importRows } from '@/app/actions/importing.js';
import { IMPORTS } from '@/lib/importers.js';

// "Import from a spreadsheet": a folded card with the column list, a sample file, and a form that takes a CSV or Excel file
// or cells pasted from Excel. `kind` is one of registrations, guests, hosts, stalls, itinerary.
export default function ImportBox({ event, kind, withEmailOption = false }) {
  const spec = IMPORTS[kind];
  return (
    <details className="card import" id={`import-${kind}`}>
      <summary><b>Import {spec.title} from a spreadsheet</b><span className="muted small"> Excel, CSV, or paste rows</span></summary>
      <p className="muted small" style={{ marginTop: '.7rem' }}>
        Put these headings in the first row: {spec.columns.map((c, i) => (
          <span key={c.key}>{i ? ', ' : ''}<b>{c.label}</b>{c.required ? ' (needed)' : ''}</span>
        ))}. {spec.help}
      </p>
      <p className="small"><a href={`/admin/events/${event.slug}/import-template?kind=${kind}`}>Download a sample CSV</a> to see the layout. Open it in Excel, replace the examples with your own rows, then upload it.</p>
      <form action={importRows}>
        <Hid eventId={event.id} tab={spec.tab} extra={{ kind }} />
        <label htmlFor={`imp-file-${kind}`}>Excel (.xlsx) or CSV file</label>
        <input id={`imp-file-${kind}`} name="file" type="file" accept=".xlsx,.csv,.tsv,.txt,text/csv" />
        <label htmlFor={`imp-paste-${kind}`}>Or paste the rows</label>
        <textarea id={`imp-paste-${kind}`} name="paste" rows={4} placeholder={'Select the cells in Excel or Google Sheets, including the heading row, copy them and paste here.'} />
        {withEmailOption ? (
          <label className="tog" style={{ marginTop: '.9rem' }}><input type="checkbox" name="send_emails" /><i /> Email each new person their login now (otherwise send it later from the Email tab)</label>
        ) : null}
        <button>Import {spec.title}</button>
      </form>
    </details>
  );
}
