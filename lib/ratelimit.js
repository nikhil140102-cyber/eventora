// Attempt limiter kept in the database, so it holds when the app runs on several short-lived servers (Vercel).
// If the database call itself fails we let the request through rather than lock everybody out.
import { db } from './db.js';

export async function tooMany(key, limit = 5, windowMs = 15 * 60 * 1000) {
  try {
    const r = await db.one(
      `select count(*)::int as n from rate_limits where key = $1 and at > now() - ($2::int * interval '1 millisecond')`,
      [key, windowMs]
    );
    return (r?.n ?? 0) >= limit;
  } catch (e) {
    console.error('rate limit check failed', e.message);
    return false;
  }
}

export async function recordFailure(key) {
  try {
    await db.query('insert into rate_limits (key) values ($1)', [key]);
    // Housekeeping: now and then drop anything older than a day.
    if (Math.random() < 0.02) await db.query(`delete from rate_limits where at < now() - interval '1 day'`);
  } catch (e) {
    console.error('rate limit write failed', e.message);
  }
}

export async function clearFailures(key) {
  try {
    await db.query('delete from rate_limits where key = $1', [key]);
  } catch (e) {
    console.error('rate limit clear failed', e.message);
  }
}
