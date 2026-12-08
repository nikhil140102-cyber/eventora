'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { isUuid } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';
import { eventFeatures } from '@/lib/features.js';

async function confirmedRegistration(userId, eventId) {
  return db.one(
    `select 1 as ok from registrations where user_id = $1 and event_id = $2 and status in ('confirmed','attended')`,
    [userId, eventId]
  );
}

export async function castVote(formData) {
  const pollId = str(formData, 'poll_id');
  const optionId = str(formData, 'option_id');
  if (!isUuid(pollId)) redirect('/portal');

  const poll = await db.one(
    `select p.id, p.event_id, p.status, e.slug from polls p join events e on e.id = p.event_id where p.id = $1`,
    [pollId]
  );
  if (!poll) redirect('/portal');
  const back = `/portal/${poll.slug}/polls`;

  const user = await guard('poll.vote', poll.event_id);
  if (!(await confirmedRegistration(user.id, poll.event_id))) redirect('/forbidden');
  if (poll.status !== 'open') redirect(url(back, { error: 'This poll is not open.' }) + `#poll-${pollId}`);
  if (!isUuid(optionId)) redirect(url(back, { error: 'Please choose an option.' }) + `#poll-${pollId}`);

  const option = await db.one('select id from poll_options where id = $1 and poll_id = $2', [optionId, pollId]);
  if (!option) redirect(url(back, { error: 'Please choose an option.' }) + `#poll-${pollId}`);

  // One vote per person per poll: the database enforces it (unique poll_id, user_id).
  await db.query(
    `insert into poll_votes (poll_id, option_id, user_id) values ($1,$2,$3) on conflict (poll_id, user_id) do nothing`,
    [pollId, optionId, user.id]
  );
  redirect(`${back}#poll-${pollId}`);
}

export async function submitFeedback(formData) {
  const formId = str(formData, 'form_id');
  if (!isUuid(formId)) redirect('/portal');

  const form = await db.one(
    `select f.id, f.event_id, f.status, e.slug from feedback_forms f join events e on e.id = f.event_id where f.id = $1`,
    [formId]
  );
  if (!form) redirect('/portal');
  const back = `/portal/${form.slug}/polls`;

  const user = await guard('feedback.submit', form.event_id);
  if (!(await confirmedRegistration(user.id, form.event_id))) redirect('/forbidden');
  if (form.status !== 'open') redirect(url(back, { error: 'Feedback is not open for this event.' }) + '#feedback');

  const questions = await db.rows('select id, kind from feedback_questions where form_id = $1 order by position', [formId]);
  const answers = [];
  for (const q of questions) {
    const raw = str(formData, `q_${q.id}`);
    if (q.kind === 'rating') {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > 5) {
        redirect(url(back, { error: 'Please give a rating from 1 to 5 for every rating question.' }) + '#feedback');
      }
      answers.push({ id: q.id, rating: n, text: null });
    } else {
      answers.push({ id: q.id, rating: null, text: raw.slice(0, 2000) });
    }
  }

  const done = await db.tx(async (t) => {
    const resp = await t.one(
      `insert into feedback_responses (form_id, user_id) values ($1,$2) on conflict (form_id, user_id) do nothing returning id`,
      [formId, user.id]
    );
    if (!resp) return false;
    for (const a of answers) {
      await t.query(
        `insert into feedback_answers (response_id, question_id, rating, text_value) values ($1,$2,$3,$4)`,
        [resp.id, a.id, a.rating, a.text]
      );
    }
    await audit(t, user.id, 'feedback.submitted', 'event', form.event_id);
    return true;
  });

  redirect(url(back, done ? { notice: 'Thank you for your feedback.' } : {}) + '#feedback');
}

// A guest tells the kitchen whether they eat Veg or Non-veg, and writes any allergy or food note. Saved on their guest-list row.
export async function saveFoodPrefs(formData) {
  const eventId = str(formData, 'event_id');
  if (!isUuid(eventId)) redirect('/portal');
  const ev = await db.one('select id, slug from events where id = $1', [eventId]);
  if (!ev) redirect('/portal');
  const user = await guard('portal.view', ev.id);
  const back = `/portal/${ev.slug}/meals`;
  if (!(await confirmedRegistration(user.id, ev.id))) redirect('/forbidden');
  if (!(await eventFeatures(ev.id)).has('meals')) redirect('/forbidden'); // food choices belong to the Meals module
  const diet = ['veg', 'nonveg'].includes(str(formData, 'diet')) ? str(formData, 'diet') : '';
  const notes = String(formData.get('food_notes') ?? '').replace(/\r\n/g, '\n').trim().slice(0, 1000);
  const rows = await db.rows(
    `select g.id from guests g left join registrations r on r.id = g.registration_id where g.event_id = $1 and (r.user_id = $2 or lower(btrim(g.email)) = lower($3))`,
    [ev.id, user.id, user.email || '']
  );
  if (!rows.length) redirect(url(back, { error: 'We could not find you on the guest list yet. Please contact the organiser.' }) + '#food');
  await db.query('update guests set diet = $2, food_notes = $3 where id = any($1::uuid[])', [rows.map((r) => r.id), diet, notes]);
  await audit(db, user.id, 'guest.food_saved', 'event', ev.id, { diet: diet || null, note: Boolean(notes) });
  redirect(url(back, { notice: diet || notes ? 'Thank you. Your food preference is saved.' : 'Saved. You have not chosen Veg or Non-veg yet.' }) + '#food');
}
