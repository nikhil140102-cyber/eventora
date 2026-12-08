import { createHmac, timingSafeEqual } from 'node:crypto';

// A guest's check-in pass is a signed code, so nobody can make one up for someone else. It is worked out from the guest's id
// and the site's secret; nothing extra is stored. The QR code on the pass holds exactly this text.
const PREFIX = 'EVX1';
const key = () => process.env.AUTH_SECRET || 'dev-only-secret-change-me-before-production';
const sign = (hex) => createHmac('sha256', key()).update(`pass:${hex}`).digest('hex').slice(0, 12);

export function passCode(guestId) {
  const hex = String(guestId).replace(/-/g, '').toLowerCase();
  return `${PREFIX}.${hex}.${sign(hex)}`;
}

// Gives back the guest id when the code is genuine, or null.
export function readPass(code) {
  const m = /^EVX1\.([0-9a-f]{32})\.([0-9a-f]{12})$/.exec(String(code || '').trim());
  if (!m) return null;
  const a = Buffer.from(sign(m[1])); const b = Buffer.from(m[2]);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const h = m[1];
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
