// Keeps the Guests tab in step with registrations: a confirmed (or attended) registration shows up as a guest,
// and a registration that is cancelled, rejected, waitlisted or pending again takes the auto-added guest row away.
// q is db or a transaction client. Not in a 'use server' file on purpose.

const SELECT = `select r.id, r.event_id, r.status, r.answers, u.full_name, u.email, u.phone, u.company, u.job_title
                  from registrations r join users u on u.id = r.user_id`;

// Food preference and allergy notes the person gave on the registration form ('Veg' or 'Non-veg', and free text).
function foodFrom(answers) {
  const a = answers && typeof answers === 'object' ? answers : {};
  const d = String(a.diet?.value ?? '').trim();
  return { diet: /^non/i.test(d) ? 'nonveg' : /^veg/i.test(d) ? 'veg' : '', notes: String(a.allergies?.value ?? '').trim().slice(0, 1000) };
}

export async function syncGuestFromRegistration(q, registrationId) {
  const r = await q.one(`${SELECT} where r.id = $1`, [registrationId]);
  if (!r) return;
  const food = foodFrom(r.answers);
  if (r.status === 'confirmed' || r.status === 'attended') {
    const g = await q.one(
      `select id, status from guests where event_id = $1 and (registration_id = $2 or lower(btrim(email)) = lower($3)) order by (registration_id = $2) desc nulls last limit 1`,
      [r.event_id, r.id, r.email]
    );
    if (g) {
      // Already on the list (invited by hand, or added earlier): link it and move the status forward, never back.
      const next = r.status === 'attended' ? 'attended' : g.status === 'invited' ? 'confirmed' : g.status === 'attended' ? 'confirmed' : g.status;
      await q.query(
        `update guests set registration_id = coalesce(registration_id, $2), status = $3,
                diet = case when diet = '' then $4 else diet end, food_notes = case when food_notes = '' then $5 else food_notes end,
                answers = $6::jsonb || answers where id = $1`,
        [g.id, r.id, next, food.diet, food.notes, JSON.stringify(r.answers || {})]
      );
    } else {
      await q.query(
        `insert into guests (event_id, full_name, company, email, phone, status, designation, side, registration_id, from_registration, diet, food_notes, answers)
         values ($1,$2,$3,$4,$5,$6,$7,'guest',$8,true,$9,$10,$11::jsonb)`,
        [r.event_id, (r.full_name || '').trim() || r.email, r.company || '', r.email, r.phone || '', r.status, r.job_title || '', r.id, food.diet, food.notes, JSON.stringify(r.answers || {})]
      );
    }
  } else {
    await q.query('delete from guests where registration_id = $1 and from_registration', [r.id]);
    await q.query(`update guests set status = case when status = 'attended' then 'confirmed' else status end where registration_id = $1`, [r.id]);
  }
}

// Same for every registration of one event, or all events (used when seeding).
export async function syncGuestsForEvent(q, eventId = null) {
  const rows = await q.rows(`select id from registrations where status in ('confirmed','attended') ${eventId ? 'and event_id = $1' : ''}`, eventId ? [eventId] : []);
  for (const r of rows) await syncGuestFromRegistration(q, r.id);
}
