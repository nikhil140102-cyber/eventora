import { NextResponse } from 'next/server';
import { db } from '@/lib/db.js';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { csvCell } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';
import { eventFeatures } from '@/lib/features.js';
import { PARTS, buildWorkbook, foodSheet, fullFileName, partOf, partSheet, summarySheet } from '@/lib/exports.js';

export const dynamic = 'force-dynamic';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const say = (error, status) => NextResponse.json({ error }, { status });

// The itinerary as a file to hand to a vendor, cut by the same filters the Itinerary tabs use. section picks the part:
//   schedule (the default), cab, flight, hotel, meals, or all (one Excel workbook with a sheet for each part you can open; filters are not used).
// /itinerary-export?section=cab&format=xlsx&status=booked&from=2026-12-12&to=2026-12-14&provider=Zoomcar&side=guest&q=name
export async function GET(req, { params }) {
  const { slug } = await params;
  const url = new URL(req.url);
  const sp = Object.fromEntries([...new Set(url.searchParams.keys())].map((k) => [k, url.searchParams.getAll(k)]));
  const format = String((sp.format || ['xlsx'])[0]).toLowerCase();
  const section = String((sp.section || ['schedule'])[0]).toLowerCase();
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return say('Unauthorised', 401);
  const event = await db.one('select id, slug, title, timezone, venue, starts_at, ends_at from events where slug = $1 and deleted_at is null', [slug]);
  if (!event) return say('Forbidden', 403);
  if (format !== 'xlsx' && format !== 'csv') return say('Unknown format: use xlsx or csv', 400);
  if (section !== 'all' && !partOf(section)) return say('Unknown section: use schedule, cab, flight, hotel, meals or all', 400);
  const tz = event.timezone || 'Asia/Kolkata';
  const features = await eventFeatures(event.id);
  const headers = { 'Cache-Control': 'no-store' };
  const send = (buf, name) => new NextResponse(buf, { headers: { ...headers, 'Content-Disposition': `attachment; filename="${name}"`, 'Content-Type': XLSX_TYPE, 'Content-Length': String(buf.length) } });

  if (section === 'all') {
    if (format !== 'xlsx') return say('The full itinerary is an Excel file: use format=xlsx', 400);
    // Only the parts this person may open and the event has switched on.
    const mine = [];
    for (const p of PARTS) if (features.has(p.module) && (await can(user.id, p.perm, event.id))) mine.push(p);
    if (!mine.length) return say('Forbidden', 403);
    const sheets = [];
    for (const p of mine) {
      sheets.push(await partSheet(event, p.key, {}));
      if (p.key === 'meals') sheets.push(await foodSheet(event));
    }
    const items = sheets.reduce((n, s) => n + s.rows.length, 0);
    await audit(db, user.id, 'itinerary.exported', 'event', event.id, { rows: items, format, section, sheets: sheets.map((s) => s.name), filter: 'Everything, all sheets' });
    return send(await buildWorkbook([summarySheet(event, sheets), ...sheets], tz), fullFileName(event));
  }

  const part = partOf(section);
  if (!(await can(user.id, part.perm, event.id))) return say('Forbidden', 403);
  if (!features.has(part.module)) return say(`${part.label} is switched off for this event`, 400);
  const sheet = await partSheet(event, section, sp);
  await audit(db, user.id, 'itinerary.exported', 'event', event.id, { rows: sheet.rows.length, format, section, filter: sheet.about });

  if (format === 'csv') {
    // A leading byte-order mark makes Excel read names in every script correctly.
    const body = [sheet.columns.map(csvCell).join(',')].concat(sheet.rows.map((r) => r.map(csvCell).join(','))).join('\r\n');
    return new NextResponse(`﻿${body}\r\n`, { headers: { ...headers, 'Content-Disposition': `attachment; filename="${sheet.file('csv')}"`, 'Content-Type': 'text/csv; charset=utf-8' } });
  }
  // The caterer gets what each guest eats on a second sheet.
  const sheets = section === 'meals' ? [sheet, await foodSheet(event)] : [sheet];
  return send(await buildWorkbook(sheets, tz), sheet.file('xlsx'));
}
