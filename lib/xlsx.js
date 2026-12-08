// A small reader for Excel (.xlsx) files, so people can upload the sheet they already have. It reads the first sheet and
// returns rows of text, the same shape as parseTable() in lib/csv.js. It needs no extra package: an .xlsx is a zip of XML files.
// Not a 'use server' file: nothing here is callable from the browser.
import zlib from 'node:zlib';

const MAX_UNZIPPED = 25 * 1024 * 1024;

function unzip(buf) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i -= 1) { if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; } }
  if (end < 0) throw new Error('not a zip');
  const total = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const files = new Map();
  let size = 0;
  for (let n = 0; n < total; n += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28); const extraLen = buf.readUInt16LE(p + 30); const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(name)) continue;
    size += usize;
    if (size > MAX_UNZIPPED) throw new Error('too big');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    files.set(name, (method === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: MAX_UNZIPPED })).toString('utf8'));
  }
  return files;
}

const unesc = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
  const k = e.toLowerCase();
  if (k === 'amp') return '&'; if (k === 'lt') return '<'; if (k === 'gt') return '>'; if (k === 'quot') return '"'; if (k === 'apos') return "'";
  return String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
const textOf = (xml) => [...String(xml).matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1])).join('');
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

// Which cell formats show a date or a time.
function dateStyles(styles) {
  const custom = new Map([...(styles.match(/<numFmt\b[^>]*>/g) || [])].map((t) => [Number((t.match(/numFmtId="(\d+)"/) || [])[1]), (t.match(/formatCode="([^"]*)"/) || [])[1] || '']));
  const isDate = (id) => {
    if ((id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58)) return true;
    const code = custom.get(id);
    if (!code) return false;
    return /[dmyhs]/i.test(unesc(code).replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));
  };
  const xfs = (styles.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/) || [''])[0];
  return [...(xfs.match(/<xf\b[^>]*>/g) || [])].map((t) => isDate(Number((t.match(/numFmtId="(\d+)"/) || [])[1])));
}

const pad = (n) => String(n).padStart(2, '0');
// An Excel date is a number of days since 1899-12-30; it carries no time zone, so it is kept as written.
function serialToText(v) {
  const ms = Math.round((Number(v) - 25569) * 86400000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(v);
  const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return d.getUTCHours() || d.getUTCMinutes() ? `${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : day;
}

export const looksLikeXlsx = (buf) => buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;

export function readXlsx(buf) {
  const files = unzip(buf);
  const wb = files.get('xl/workbook.xml') || '';
  const rels = files.get('xl/_rels/workbook.xml.rels') || '';
  let path = 'xl/worksheets/sheet1.xml';
  const rid = (wb.match(/<sheet\b[^>]*\br:id="([^"]+)"/) || [])[1];
  if (rid) {
    const rel = (rels.match(/<Relationship\b[^>]*>/g) || []).find((t) => t.includes(`Id="${rid}"`));
    const target = rel && (rel.match(/Target="([^"]+)"/) || [])[1];
    if (target) path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  }
  const sheet = files.get(path) || files.get([...files.keys()].filter((k) => k.startsWith('xl/worksheets/')).sort()[0]);
  if (!sheet) throw new Error('no sheet');
  const shared = [...(files.get('xl/sharedStrings.xml') || '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const dates = dateStyles(files.get('xl/styles.xml') || '');
  const rows = [];
  for (const rm of sheet.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const rowNo = Number((rm[1].match(/\br="(\d+)"/) || [])[1]) || rows.length + 1;
    const cells = [];
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1]; const inner = cm[2] || '';
      const ref = (attrs.match(/\br="([A-Z]+\d+)"/) || [])[1];
      const type = (attrs.match(/\bt="(\w+)"/) || [])[1] || 'n';
      const style = Number((attrs.match(/\bs="(\d+)"/) || [])[1] || 0);
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = '';
      if (type === 's') val = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') val = textOf(inner);
      else if (type === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else if (v !== undefined) val = type === 'str' || type === 'e' ? unesc(v) : dates[style] && Number.isFinite(Number(v)) ? serialToText(v) : unesc(v);
      const i = ref ? colIndex(ref) : cells.length;
      while (cells.length < i) cells.push('');
      cells[i] = String(val).trim();
    }
    while (rows.length < rowNo - 1) rows.push([]);
    rows[rowNo - 1] = cells;
  }
  return rows;
}
