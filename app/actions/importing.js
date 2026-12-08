'use server';

import { redirect } from 'next/navigation';
import { guard, str, url } from '@/lib/guard.js';
import { eventById } from '@/lib/eventtools.js';
import { parseTable, readSheet } from '@/lib/csv.js';
import { looksLikeXlsx, readXlsx } from '@/lib/xlsx.js';
import { IMPORTS, MAX_FILE_BYTES, RUNNERS } from '@/lib/importers.js';

// Import rows from a spreadsheet: a CSV or Excel file, or cells pasted from Excel or Google Sheets.
// Checks the permission for what is being imported, so nobody can import into a list they cannot edit.
export async function importRows(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const kind = str(formData, 'kind');
  const spec = IMPORTS[kind];
  if (!spec) redirect(`/admin/events/${e.slug}?error=${encodeURIComponent('Unknown import.')}`);
  const user = await guard(spec.perm, e.id);
  const back = (p) => url(`/admin/events/${e.slug}/${spec.tab}`, p);

  let table;
  try {
    const file = formData.get('file');
    const pasted = String(formData.get('paste') ?? '');
    if (file && typeof file === 'object' && file.size > 0) {
      if (file.size > MAX_FILE_BYTES) redirect(back({ error: 'That file is too large. Please keep it under 2 MB.' }));
      const buf = Buffer.from(await file.arrayBuffer());
      if (looksLikeXlsx(buf)) table = readXlsx(buf);
      else if (/\.xls$/i.test(String(file.name)) || (buf[0] === 0xd0 && buf[1] === 0xcf)) redirect(back({ error: 'That is an older Excel file (.xls). Open it and choose Save As, then Excel Workbook (.xlsx) or CSV, and upload that.' }));
      else table = parseTable(buf.toString('utf8'));
    } else if (pasted.trim()) {
      if (pasted.length > MAX_FILE_BYTES) redirect(back({ error: 'That is too much text. Please paste fewer rows.' }));
      table = parseTable(pasted);
    } else {
      redirect(back({ error: 'Choose a file to upload, or paste the rows into the box.' }));
    }
  } catch (err) {
    if (err?.digest?.startsWith?.('NEXT_REDIRECT')) throw err;
    redirect(back({ error: 'That file could not be read. Save it as CSV or Excel (.xlsx) and try again.' }));
  }

  const sheet = readSheet(table, spec.columns);
  if (sheet.error) redirect(back({ error: sheet.error }));

  let result;
  try {
    result = await RUNNERS[kind]({ event: e, user, records: sheet.records, options: { sendEmails: formData.get('send_emails') === 'on' } });
  } catch (err) {
    if (err?.digest?.startsWith?.('NEXT_REDIRECT')) throw err;
    console.error('import failed', err);
    redirect(back({ error: 'The import stopped because of a problem. Nothing after the last good row was added. Please check the sheet and try again.' }));
  }

  const { added, skipped } = result;
  const noun = added === 1 ? spec.noun : spec.title;
  const parts = [`${added} ${noun} imported.`];
  if (skipped.length) {
    const shown = skipped.slice(0, 5).map((s) => `row ${s.row} (${s.why})`).join(', ');
    parts.push(`${skipped.length} skipped: ${shown}${skipped.length > 5 ? `, and ${skipped.length - 5} more` : ''}.`);
  }
  if (sheet.ignored?.length) parts.push(`Ignored ${sheet.ignored.length} other ${sheet.ignored.length === 1 ? 'column' : 'columns'} that ${spec.title} do not use: ${sheet.ignored.slice(0, 5).join(', ')}${sheet.ignored.length > 5 ? ', and more' : ''}.`);
  if (result.note) parts.push(result.note);
  const msg = parts.join(' ').slice(0, 900);
  redirect(back(added > 0 || skipped.length === 0 ? { notice: msg } : { error: msg }));
}
