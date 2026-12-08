import { db } from './db.js';
import { hashPassword, randomPassword, TEMP_PASSWORD_HOURS } from './passwords.js';
import { appUrl, sendTemplate } from './mail.js';
import { fmt } from './format.js';

// Gives the user a new temporary password and emails it with the given template.
// Kept out of the "use server" action files on purpose: it must never be callable from the browser.
export async function issueTemporaryLogin(user, templateKey, extraVars = {}) {
  const password = randomPassword();
  const expires = new Date(Date.now() + TEMP_PASSWORD_HOURS * 3600 * 1000);
  await db.query(
    `update users set password_hash = $2, must_change_password = true, temp_credential_expires_at = $3::timestamptz, updated_at = now() where id = $1`,
    [user.id, await hashPassword(password), expires.toISOString()]
  );
  await sendTemplate(templateKey, user.email, {
    name: user.full_name || user.email,
    email: user.email,
    password,
    login_url: `${appUrl()}/login`,
    expires: fmt(expires),
    ...extraVars,
  });
}

// Sets a password chosen by a person or by an admin. No email, no forced change.
export const MIN_PASSWORD = 8;
export async function setChosenPassword(userId, password) {
  await db.query(
    `update users set password_hash = $2, must_change_password = false, temp_credential_expires_at = null, board_password_enc = null, updated_at = now() where id = $1`,
    [userId, await hashPassword(password)]
  );
}
