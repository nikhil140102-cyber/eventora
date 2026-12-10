import crypto from 'node:crypto';

// Small secrets the Super Admin types into the app (the mail password or the Resend API key) are kept encrypted (AES-256-GCM) in platform_settings.
// The key comes from DOCUMENTS_KEY, or from AUTH_SECRET if that is not set. Not a 'use server' file: nothing here is callable from the browser.
// If the key ever changes, openText returns null and the app asks for the secret again instead of failing.

function key() {
  const secret = process.env.DOCUMENTS_KEY || process.env.AUTH_SECRET || 'dev-only-secret-change-me-before-production';
  return crypto.createHash('sha256').update(`eventora-secrets:${secret}`).digest();
}

export function sealText(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64')}`;
}

export function openText(sealed) {
  try {
    const s = String(sealed || '');
    if (!s.startsWith('v1:')) return null;
    const b = Buffer.from(s.slice(3), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
