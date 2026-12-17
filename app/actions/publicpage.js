'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { isUuid } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';
import { HERO_SIZE, SAMPLE_HEROES } from '@/lib/publicpage.js';
import { inspectImage, MAX_HERO_BYTES } from '@/lib/herocover.js';
import { BUILTIN, DEFAULT_ACCEPT, DEFAULT_BUTTON, SECTION, builtinOf, cleanKind, cleanOptions, cleanWidth, ensureFields, httpLink, newKey } from '@/lib/formfields.js';

// The public page of an event (hero picture and registration form), edited on the Details tab under "Public page". Needs the event.setup permission.

async function eventOf(formData) {
  const id = str(formData, 'event_id');
  if (!isUuid(id)) redirect('/admin/events');
  const e = await db.one('select id, slug from events where id = $1', [id]);
  if (!e) redirect('/admin/events');
  const user = await guard('event.setup', e.id);
  return { e, user };
}
const back = (e, params = {}, hash = '') => `${url(`/admin/events/${e.slug}`, { ...params, open: 'public' })}${hash || '#public-page'}`;

/* ---------- Hero picture ---------- */

export async function useSampleHero(formData) {
  const { e, user } = await eventOf(formData);
  const s = SAMPLE_HEROES.find((x) => x.key === str(formData, 'sample'));
  if (!s) redirect(back(e, { error: 'Choose one of the sample pictures.' }, '#hero'));
  await db.tx(async (t) => {
    await t.query('update events set cover_url = $2 where id = $1', [e.id, s.url]);
    await t.query('delete from event_cover_images where event_id = $1', [e.id]);
  });
  await audit(db, user.id, 'event.hero.sample', 'event', e.id, { sample: s.key });
  redirect(back(e, { notice: `The “${s.name}” picture is now at the top of the public page.` }, '#hero'));
}

export async function uploadHero(formData) {
  const { e, user } = await eventOf(formData);
  const file = formData.get('file');
  if (!file || typeof file === 'string' || !file.size) redirect(back(e, { error: 'Choose a picture to upload first.' }, '#hero'));
  if (file.size > MAX_HERO_BYTES) redirect(back(e, { error: `That picture is ${(file.size / 1048576).toFixed(1)} MB. Please use one under ${HERO_SIZE.maxMB} MB.` }, '#hero'));
  const buf = Buffer.from(await file.arrayBuffer());
  const info = inspectImage(buf);
  if (!info) redirect(back(e, { error: 'Please upload a JPG, PNG or WebP picture.' }, '#hero'));
  if (info.width < 800 || info.height < 300) redirect(back(e, { error: `That picture is only ${info.width} × ${info.height} px, which is too small and would look blurry. Please use one at least ${HERO_SIZE.minW} × ${HERO_SIZE.minH} px (best ${HERO_SIZE.w} × ${HERO_SIZE.h} px).` }, '#hero'));
  const stamp = Date.now();
  await db.tx(async (t) => {
    await t.query(
      `insert into event_cover_images (event_id, mime, data, width, height, updated_at) values ($1,$2,$3,$4,$5,now())
       on conflict (event_id) do update set mime = excluded.mime, data = excluded.data, width = excluded.width, height = excluded.height, updated_at = now()`,
      [e.id, info.mime, buf, info.width, info.height]
    );
    await t.query('update events set cover_url = $2 where id = $1', [e.id, `/e/${e.slug}/cover?v=${stamp}`]);
  });
  await audit(db, user.id, 'event.hero.uploaded', 'event', e.id, { width: info.width, height: info.height, bytes: buf.length });
  const small = info.width < HERO_SIZE.minW || info.height < HERO_SIZE.minH;
  const portrait = info.height > info.width;
  const warn = portrait ? ' It is a tall picture, so the top and bottom will be cropped. A wide picture works better.' : small ? ` It is smaller than the ${HERO_SIZE.minW} × ${HERO_SIZE.minH} px we recommend, so it may look soft on large screens.` : '';
  redirect(back(e, { notice: `Picture uploaded (${info.width} × ${info.height} px).${warn}` }, '#hero'));
}

export async function setHeroLink(formData) {
  const { e, user } = await eventOf(formData);
  const link = str(formData, 'cover_url').slice(0, 600);
  if (!/^https:\/\/[^\s]+$/i.test(link)) redirect(back(e, { error: 'The picture link must start with https://' }, '#hero'));
  await db.tx(async (t) => {
    await t.query('update events set cover_url = $2 where id = $1', [e.id, link]);
    await t.query('delete from event_cover_images where event_id = $1', [e.id]);
  });
  await audit(db, user.id, 'event.hero.link', 'event', e.id, {});
  redirect(back(e, { notice: 'The picture link is saved.' }, '#hero'));
}

export async function clearHero(formData) {
  const { e, user } = await eventOf(formData);
  await db.tx(async (t) => {
    await t.query(`update events set cover_url = '' where id = $1`, [e.id]);
    await t.query('delete from event_cover_images where event_id = $1', [e.id]);
  });
  await audit(db, user.id, 'event.hero.cleared', 'event', e.id, {});
  redirect(back(e, { notice: 'The picture was removed. The page now shows Eventora’s designed cover.' }, '#hero'));
}

/* ---------- Registration form ---------- */

const MAX_FIELDS = 30;

export async function addFormField(formData) {
  const { e, user } = await eventOf(formData);
  await ensureFields(e.id);
  const label = str(formData, 'label').slice(0, 80);
  const kind = cleanKind(str(formData, 'kind'));
  const options = kind === 'choice' ? cleanOptions(str(formData, 'options')) : '';
  if (!label) redirect(back(e, { error: 'Please write the question.' }, '#form'));
  if (kind === 'choice' && options.split('\n').filter(Boolean).length < 2) redirect(back(e, { error: 'A drop-down needs at least two choices, one on each line.' }, '#form'));
  const n = (await db.one('select count(*)::int as n from event_form_fields where event_id = $1', [e.id])).n;
  if (n >= MAX_FIELDS) redirect(back(e, { error: `A form can have up to ${MAX_FIELDS} questions.` }, '#form'));
  await db.query(
    `insert into event_form_fields (event_id, field_key, builtin, label, kind, options, help, required, enabled, width, position)
     values ($1,$2,false,$3,$4,$5,$6,$7,true,$8,(select coalesce(max(position),0)+1 from event_form_fields where event_id = $1))`,
    [e.id, newKey(), label, kind, options, str(formData, 'help').slice(0, 160), formData.get('required') === 'on', cleanWidth(str(formData, 'width')) || 100]
  );
  await audit(db, user.id, 'event.form.field_added', 'event', e.id, { label });
  redirect(back(e, { notice: `Question added: ${label}` }, '#form'));
}

export async function saveFormField(formData) {
  const { e, user } = await eventOf(formData);
  await ensureFields(e.id);
  const id = str(formData, 'id');
  const f = isUuid(id) ? await db.one('select * from event_form_fields where id = $1 and event_id = $2', [id, e.id]) : null;
  if (!f) redirect(back(e, { error: 'That question was not found.' }, '#form'));
  const locked = builtinOf(f.field_key)?.locked;
  const label = str(formData, 'label').slice(0, 80);
  if (!label) redirect(back(e, { error: 'The question cannot be empty.' }, '#form'));
  const isSection = f.kind === SECTION;
  const kind = isSection ? SECTION : f.builtin ? f.kind : cleanKind(str(formData, 'kind'));
  const options = isSection ? '' : f.builtin ? f.options : (kind === 'choice' ? cleanOptions(str(formData, 'options')) : '');
  if (!f.builtin && kind === 'choice' && options.split('\n').filter(Boolean).length < 2) redirect(back(e, { error: 'A drop-down needs at least two choices, one on each line.' }, '#form'));
  await db.query(
    `update event_form_fields set label = $3, kind = $4, options = $5, help = $6, required = $7, enabled = $8, width = $9 where id = $1 and event_id = $2`,
    [id, e.id, label, kind, options, str(formData, 'help').slice(0, isSection ? 300 : 160), locked ? true : isSection ? false : formData.get('required') === 'on', locked ? true : formData.get('enabled') === 'on',
      isSection ? null : (cleanWidth(str(formData, 'width')) ?? f.width ?? null)]
  );
  await audit(db, user.id, 'event.form.field_saved', 'event', e.id, { field: f.field_key });
  redirect(back(e, { notice: 'Question saved.' }, `#field-${id}`));
}

export async function moveFormField(formData) {
  const { e } = await eventOf(formData);
  await ensureFields(e.id);
  const id = str(formData, 'id');
  const up = str(formData, 'dir') === 'up';
  const rows = await db.rows('select id from event_form_fields where event_id = $1 order by position, created_at', [e.id]);
  const i = rows.findIndex((r) => r.id === id);
  const j = up ? i - 1 : i + 1;
  if (i >= 0 && j >= 0 && j < rows.length) {
    [rows[i], rows[j]] = [rows[j], rows[i]];
    await db.tx(async (t) => {
      for (let k = 0; k < rows.length; k += 1) await t.query('update event_form_fields set position = $2 where id = $1', [rows[k].id, k + 1]);
    });
  }
  redirect(back(e, {}, `#field-${id}`));
}

export async function deleteFormField(formData) {
  const { e, user } = await eventOf(formData);
  const id = str(formData, 'id');
  const f = isUuid(id) ? await db.one('select * from event_form_fields where id = $1 and event_id = $2', [id, e.id]) : null;
  if (!f) redirect(back(e, { error: 'That question was not found.' }, '#form'));
  if (builtinOf(f.field_key)?.locked) redirect(back(e, { error: 'Name and email cannot be removed: every registration needs them.' }, '#form'));
  await db.query('delete from event_form_fields where id = $1', [id]);
  await audit(db, user.id, 'event.form.field_removed', 'event', e.id, { label: f.label, field: f.field_key });
  const what = f.kind === SECTION ? 'Section' : 'Question';
  redirect(back(e, { notice: f.builtin ? `${what} removed: ${f.label}. You can add it back from “Standard questions you removed”.` : `${what} removed: ${f.label}. Answers people already gave are kept.` }, '#form'));
}

export async function resetFormFields(formData) {
  const { e, user } = await eventOf(formData);
  await db.query('delete from event_form_fields where event_id = $1', [e.id]);
  await ensureFields(e.id);
  await audit(db, user.id, 'event.form.reset', 'event', e.id, {});
  redirect(back(e, { notice: 'The form is back to the standard questions.' }, '#form'));
}

// A section heading: a title and a line of text that group the questions under it. It asks nothing.
export async function addFormSection(formData) {
  const { e, user } = await eventOf(formData);
  await ensureFields(e.id);
  const label = str(formData, 'label').slice(0, 80);
  if (!label) redirect(back(e, { error: 'Please write the heading.' }, '#form'));
  const n = (await db.one('select count(*)::int as n from event_form_fields where event_id = $1', [e.id])).n;
  if (n >= MAX_FIELDS) redirect(back(e, { error: `A form can have up to ${MAX_FIELDS} items.` }, '#form'));
  await db.query(
    `insert into event_form_fields (event_id, field_key, builtin, label, kind, options, help, required, enabled, position)
     values ($1,$2,false,$3,'section','',$4,false,true,(select coalesce(max(position),0)+1 from event_form_fields where event_id = $1))`,
    [e.id, newKey(), label, str(formData, 'help').slice(0, 300)]
  );
  await audit(db, user.id, 'event.form.section_added', 'event', e.id, { label });
  redirect(back(e, { notice: `Section added: ${label}` }, '#form'));
}

// Puts back a standard question (phone, company, job title, food preference, allergies) that was removed.
export async function restoreStandardQuestion(formData) {
  const { e, user } = await eventOf(formData);
  await ensureFields(e.id);
  const b = builtinOf(str(formData, 'key'));
  if (!b || b.locked) redirect(back(e, { error: 'That question was not found.' }, '#form'));
  const have = await db.one('select id from event_form_fields where event_id = $1 and field_key = $2', [e.id, b.key]);
  if (have) redirect(back(e, { notice: `${b.label} is already on the form.` }, '#form'));
  const n = (await db.one('select count(*)::int as n from event_form_fields where event_id = $1', [e.id])).n;
  if (n >= MAX_FIELDS) redirect(back(e, { error: `A form can have up to ${MAX_FIELDS} items.` }, '#form'));
  await db.query(
    `insert into event_form_fields (event_id, field_key, builtin, label, kind, options, help, required, enabled, position)
     values ($1,$2,true,$3,$4,$5,$6,false,true,(select coalesce(max(position),0)+1 from event_form_fields where event_id = $1))`,
    [e.id, b.key, b.label, b.kind, b.options || '', b.help || '']
  );
  await audit(db, user.id, 'event.form.standard_restored', 'event', e.id, { field: b.key });
  redirect(back(e, { notice: `${b.label} is back on the form.` }, '#form'));
}

// An empty form: only name and email (always needed). Everything else is added by hand.
export async function startBlankForm(formData) {
  const { e, user } = await eventOf(formData);
  await db.tx(async (t) => {
    await t.query('delete from event_form_fields where event_id = $1', [e.id]);
    let pos = 0;
    for (const b of BUILTIN.filter((x) => x.locked)) {
      pos += 1;
      await t.query(
        `insert into event_form_fields (event_id, field_key, builtin, label, kind, options, help, required, enabled, position) values ($1,$2,true,$3,$4,'','',true,true,$5)`,
        [e.id, b.key, b.label, b.kind, pos]
      );
    }
  });
  await audit(db, user.id, 'event.form.blank', 'event', e.id, {});
  redirect(back(e, { notice: 'The form now has only Name and Email. Add the questions you want below.' }, '#form'));
}

// The end of the form: an acceptance tick box (with the manager's own words and an optional link) and the words on the Register button.
export async function saveFormSettings(formData) {
  const { e, user } = await eventOf(formData);
  const on = formData.get('accept_on') === 'on';
  const text = str(formData, 'accept_text').slice(0, 300);
  const link = str(formData, 'accept_url');
  const button = str(formData, 'button_text').slice(0, 30);
  if (link && !httpLink(link)) redirect(back(e, { error: 'The link must start with http:// or https://.' }, '#form-end'));
  await db.query(
    `insert into event_form_settings (event_id, accept_on, accept_text, accept_url, button_text) values ($1,$2,$3,$4,$5)
     on conflict (event_id) do update set accept_on = excluded.accept_on, accept_text = excluded.accept_text, accept_url = excluded.accept_url, button_text = excluded.button_text`,
    [e.id, on, text === DEFAULT_ACCEPT ? '' : text, link ? httpLink(link) : '', button === DEFAULT_BUTTON ? '' : button]
  );
  await audit(db, user.id, 'event.form.settings_saved', 'event', e.id, { accept: on });
  redirect(back(e, { notice: on ? 'Saved. Guests must tick the acceptance box to register.' : 'Saved. The acceptance box is off.' }, '#form-end'));
}
