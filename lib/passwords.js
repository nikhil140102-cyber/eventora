import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

export const hashPassword = (password) => bcrypt.hash(password, 10);

export async function verifyPassword(password, hash) {
  if (!hash) return false;
  return bcrypt.compare(password, hash);
}

// No look-alike characters (0/O, 1/l/I) so a typed password is easy to read from an email.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

export function randomPassword(length = 10) {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

export const TEMP_PASSWORD_HOURS = 48;
