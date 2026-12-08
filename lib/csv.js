// Reading a spreadsheet that was saved as CSV, or rows pasted straight from Excel or Google Sheets (those arrive tab separated).
// Not a 'use server' file: nothing here is callable from the browser.

// Splits text into rows of cells. Handles quotes, doubled quotes, line breaks inside quotes, a leading byte-order mark,
// and works out whether the cells are separated by tabs, commas or semicolons.
export function parseTable(text) {
  const s = String(text ?? '').replace(/^﻿/, '');
  const first = s.split(/\r?\n/).find((l) => l.trim()) || '';
  const count = (ch) => { let n = 0; let q = false; for (const c of first) { if (c === '"') q = !q; else if (!q && c === ch) n += 1; } return n; };
  const tabs = count('\t'); const commas = count(','); const semis = count(';');
  const d = tabs > 0 ? '\t' : semis > commas ? ';' : ',';
  const rows = [];
  let row = []; let cell = ''; let q = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i += 1; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === d) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i += 1; row.push(cell); cell = ''; rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => String(x).trim()));
}

// "Full Name", "full_name" and "FULLNAME" are all the same heading.
export const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Matches the first row against the wanted columns ({ key, label, aliases, required }) and returns one record per filled row.
// Each record has `row` (its line in the sheet, where the heading is row 1) plus a trimmed string for every column that was found.
export function readSheet(table, columns, { maxRows = 2000 } = {}) {
  if (!table || table.length === 0 || table.every((r) => r.every((c) => c === ''))) {
    return { error: 'The sheet is empty. Put the column names in the first row, then one row for each entry.' };
  }
  const header = table[0].map(norm);
  const idx = {};
  const parts = {};
  for (const col of columns) {
    const names = [col.key, col.label, ...(col.aliases || [])].map(norm);
    const i = header.findIndex((h) => h && names.includes(h));
    if (i >= 0) idx[col.key] = i;
    else if (col.parts) {
      // No single column (a "Full name"), but separate ones that make it up (a "First name" and a "Last name").
      const found = col.parts.map((list) => header.findIndex((h) => h && list.map(norm).includes(h)));
      if (found.every((n) => n >= 0)) parts[col.key] = found;
    }
  }
  if (Object.keys(idx).length + Object.keys(parts).length === 0) {
    return { error: `The first row must be the column names, for example: ${columns.slice(0, 4).map((c) => c.label).join(', ')}. Download the template to see the layout.` };
  }
  const missing = columns.filter((c) => c.required && !(c.key in idx) && !(c.key in parts));
  if (missing.length) return { error: `The sheet needs a "${missing[0].label}" column in the first row. Download the template to see the layout.` };
  const body = table.slice(1);
  const records = [];
  body.forEach((r, n) => {
    if (r.every((c) => c === '')) return;
    const rec = { row: n + 2 };
    for (const k of Object.keys(idx)) rec[k] = String(r[idx[k]] ?? '').trim();
    for (const k of Object.keys(parts)) rec[k] = parts[k].map((n) => String(r[n] ?? '').trim()).filter(Boolean).join(' ');
    records.push(rec);
  });
  if (records.length === 0) return { error: 'There are no rows under the column names. Add one row for each entry.' };
  if (records.length > maxRows) return { error: `That is ${records.length} rows. Please import up to ${maxRows} at a time.` };
  // Every other column in the file is left out on purpose: only the columns this list has are read.
  const used = new Set([...Object.values(idx), ...Object.values(parts).flat()]);
  const ignored = table[0].filter((h, i) => h && !used.has(i));
  return { records, ignored };
}

const q = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// The sample file people download: the column names plus a couple of example rows. A BOM makes Excel read it as UTF-8.
export const templateCsv = (columns, examples) => `﻿${[columns.map((c) => c.label).map(q).join(','), ...examples.map((r) => r.map(q).join(','))].join('\r\n')}\r\n`;
