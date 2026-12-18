import { db } from './db.js';

// Platform-wide switches the Super Admin controls (see /admin/platform).
export const SETTING_DEFAULTS = {
  document_retention_days: '30',
  // How many days an event deleted by the team stays in the Bin (and can be restored) before it is removed for good.
  bin_days: '30',
  public_registration_enabled: '1',
  sync_api_enabled: '1',
  // 1 = Admins also see what Super Admins changed in the Audit log. 0 = the Audit log shows an Admin only the changes made by their own team.
  audit_show_super: '0',
};

export async function getSettings() {
  // The sealed mail password never travels with the ordinary settings.
  const rows = await db.rows("select key, value from platform_settings where key <> 'mail_secret'");
  return { ...SETTING_DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}

export async function getSetting(key) {
  return (await getSettings())[key];
}

export async function setSetting(key, value, userId) {
  await db.query(
    `insert into platform_settings (key, value, updated_by, updated_at) values ($1,$2,$3,now())
     on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
    [key, String(value), userId]
  );
}
