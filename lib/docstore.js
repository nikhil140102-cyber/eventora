import crypto from 'node:crypto';
import { db } from './db.js';

// ID documents are stored encrypted (AES-256-GCM) inside the database. The key comes from DOCUMENTS_KEY,
// or from AUTH_SECRET if that is not set. Not a 'use server' file: nothing here is callable from the browser.

export const MAX_DOC_BYTES = 4 * 1024 * 1024; // hosts like Vercel refuse request bodies above about 4.5 MB
// Every guest uploads two documents: Document 1 proves who they are, Document 2 proves where they live.
// Each slot has a short list of what can be uploaded for it (saved with the file as its "kind").
export const DOC_SLOTS = [
  { key: 'identity_proof', n: 1, title: 'Identity verification', kinds: ['Aadhaar', 'PAN', 'Passport', 'Driving licence', 'Voter ID', 'Other ID'] },
  { key: 'address_proof', n: 2, title: 'Address verification', kinds: ['Aadhaar', 'Passport', 'Driving licence', 'Utility bill', 'Rental agreement', 'Bank statement', 'Other proof'] },
];
export const DOC_TYPES = DOC_SLOTS.map((s) => [s.key, s.title]);
// The older single-type values are still understood, so documents uploaded before the two slots existed keep their name.
export const DOC_LABEL = { ...Object.fromEntries(DOC_TYPES), aadhaar: 'Aadhaar', pan: 'PAN', passport: 'Passport', other: 'Other ID' };
export const slotOf = (type) => DOC_SLOTS.find((s) => s.key === type) || null;
// The kind picked in the form, if it is one this slot allows (otherwise blank).
export const kindFor = (slot, value) => (slot && slot.kinds.includes(String(value || '')) ? String(value) : '');

function key() {
  const secret = process.env.DOCUMENTS_KEY || process.env.AUTH_SECRET || 'dev-only-secret-change-me-before-production';
  return crypto.createHash('sha256').update(`eventora-documents:${secret}`).digest();
}

export function seal(buffer) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(buffer), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}

export function unseal(blob) {
  const b = Buffer.from(blob);
  const d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

// Only PDF, JPEG and PNG are accepted, judged by the file's first bytes and not by its name.
export function sniff(buf) {
  if (buf.length > 4 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length > 7 && buf[0] === 0x89 && buf.subarray(1, 4).toString('latin1') === 'PNG') return { mime: 'image/png', ext: 'png' };
  return null;
}

// Which of a guest's documents the registration desk may show when their pass is scanned: the ones that carry a photo of the person.
// Identity documents always do. Of the address documents only Aadhaar, Passport and Driving licence do (a utility bill or bank statement never reaches the desk).
const PHOTO_KINDS = ['Aadhaar', 'Passport', 'Driving licence'];
export const isPhotoId = (d) => d.doc_type !== 'address_proof' || PHOTO_KINDS.includes(d.kind);
export const docLabel = (d) => d.kind || DOC_LABEL[d.doc_type] || 'ID';
// The ID pictures on file for a guest (rejected ones are left out), identity documents first.
export async function photoIdsFor(guest) {
  const rows = await db.rows(
    `select id, doc_type, kind, mime from guest_documents
      where event_id = $1 and status <> 'rejected' and (guest_id = $2 or ($3::uuid is not null and registration_id = $3::uuid))
      order by (doc_type = 'address_proof'), uploaded_at`,
    [guest.event_id, guest.id, guest.registration_id || null]
  );
  return rows.filter(isPhotoId);
}

// Deletes documents past their retention date. Returns how many were removed.
export async function purgeExpiredDocuments() {
  const rows = await db.rows('delete from guest_documents where delete_after < now() returning id');
  return rows.length;
}
