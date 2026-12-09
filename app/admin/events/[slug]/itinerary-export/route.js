import { NextResponse } from 'next/server';
import { db } from '@/lib/db.js';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { csvCell, fmt } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';
import { EXPORT_COLUMNS, describeFilter, exportFileName, exportRows, itineraryItems, readFilter } from '@/lib/itinerary.js';

export const dynamic = 'force-dynamic';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const WIDTHS = [6, 17, 11, 11, 11, 34, 28, 26, 40];

// The schedule as a file to hand to a vendor, cut by the same filters the Itinerary tab uses:
// /itinerary-export?format=xlsx&type=pickup&type=transfer&from=2026-12-12&to=2026-12-14&for=everyone&q=name
export async function GET(req, { params }) {
  const { slug } = await params;
  const sp = Object.fromEntries([...new Set(new URL(req.url).searchParams.keys())].map((k) => [k, new URL(req.url).searchParams.getAll(k)]));
  const format = String((sp.format || ['xlsx'])[0]).toLowerCase();
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const event = await db.one('select id, slug, title, timezone from events where slug = $1', [slug]);
  if (!event || !(await can(user.id, 'itinerary.manage', event.id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (format !== 'xlsx' && format !== 'csv') return NextResponse.json({ error: 'Unknown format: use xlsx or csv' }, { status: 400 });

  const f = readFilter(sp);
  const [items, groups] = await Promise.all([itineraryItems(event, f), db.rows('select id, name from event_groups where event_id = $1', [event.id])]);
  const tz = event.timezone || 'Asia/Kolkata';
  const rows = exportRows(items, tz);
  const about = describeFilter(f, groups);
  await audit(db, user.id, 'itinerary.exported', 'event', event.id, { rows: rows.length, format, filter: about });

  const headers = { 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${exportFileName(event, f, format)}"` };
  if (format === 'csv') {
    // A leading byte-order mark makes Excel read names in every script correctly.
    const body = [EXPORT_COLUMNS.join(',')].concat(rows.map((r) => r.map(csvCell).join(','))).join('\r\n');
    return new NextResponse(`﻿${body}\r\n`, { headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' } });
  }

  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Eventora';
  const ws = wb.addWorksheet('Itinerary', { views: [{ state: 'frozen', ySplit: 5 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '5:5' } });
  ws.columns = EXPORT_COLUMNS.map((header, i) => ({ key: `c${i}`, width: WIDTHS[i] }));
  const last = EXPORT_COLUMNS.length;
  const note = (r, text, font) => { ws.mergeCells(r, 1, r, last); const c = ws.getCell(r, 1); c.value = text; c.font = font; c.alignment = { vertical: 'middle', wrapText: true }; };
  note(1, event.title, { bold: true, size: 15 });
  note(2, about, { size: 11, color: { argb: 'FF444444' } });
  note(3, `${rows.length} ${rows.length === 1 ? 'item' : 'items'}. Times are ${tz}. Prepared ${fmt(new Date(), tz)}.`, { size: 10, color: { argb: 'FF777777' } });
  ws.getRow(1).height = 24;
  const head = ws.getRow(5);
  EXPORT_COLUMNS.forEach((h, i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2B2A33' } };
    c.alignment = { vertical: 'middle', horizontal: i === 0 ? 'center' : 'left' };
  });
  head.height = 22;
  const line = { style: 'thin', color: { argb: 'FFD9D7E0' } };
  rows.forEach((r, n) => {
    const row = ws.getRow(6 + n);
    r.forEach((v, i) => {
      const c = row.getCell(i + 1);
      c.value = v;
      c.alignment = { vertical: 'top', wrapText: true, horizontal: i === 0 ? 'center' : 'left' };
      c.border = { top: line, bottom: line, left: line, right: line };
    });
  });
  ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: Math.max(5, 5 + rows.length), column: last } };
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return new NextResponse(buf, { headers: { ...headers, 'Content-Type': XLSX_TYPE, 'Content-Length': String(buf.length) } });
}
