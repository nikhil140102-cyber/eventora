import { PGlite } from '@electric-sql/pglite';
const db = new PGlite('/home/claude/eventora-events/data/pgdata');
const r = await db.query("select g.full_name, g.email, g.phone, g.status, g.side, g.registration_id, e.slug from guests g join events e on e.id=g.event_id where g.full_name like 'Phone%' or g.email like 'phone%'");
console.log(JSON.stringify(r.rows));
