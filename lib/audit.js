import { db } from './db.js';

// q is db, or the "t" passed to db.tx.
export async function audit(q, actorId, action, entity = '', entityId = '', detail = {}) {
  await (q || db).query(
    `insert into audit_log (actor_id, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5::jsonb)`,
    [actorId || null, action, entity, String(entityId || ''), JSON.stringify(detail)]
  );
}
