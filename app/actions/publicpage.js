'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { isUuid } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';
import { HERO_SIZE, SAMPLE_HEROES } from '@/lib/publicpage.js';
import { inspectImage, MAX_HERO_BYTES } from '@/lib/herocover.js';
import { CARD_IMAGE_MIN_H, CARD_IMAGE_MIN_W, MAX_CARD_IMAGE_BYTES, MAX_CARD_ROWS, MAX_FAQS, MAX_SPEAKERS, MAX_SPEAKER_BYTES, MAX_TAGLINES, SPEAKER_LINKS, SPEAKER_MIN_PX, TAGLINE_MAX, clean, cleanLine, cleanLink, cleanMapLink } from '@/lib/pagecontent.js';
import { MAX_SECTIONS, SESSION_TITLE, cleanBody, cleanTitle, ensureSections } from '@/lib/sections.js';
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

/* ---------- Description sections (Session and the others) ---------- */

async function sectionOf(formData, e) {
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect(back(e, { error: 'That section was not found.' }, '#sections'));
  const sec = await db.one('select id, kind, position, title from event_sections where id = $1 and event_id = $2', [id, e.id]);
  if (!sec) redirect(back(e, { error: 'That section was not found.' }, '#sections'));
  return sec;
}

export async function saveSection(formData) {
  const { e, user } = await eventOf(formData);
  const sec = await sectionOf(formData, e);
  const title = cleanTitle(formData.get('title'));
  if (!title) redirect(back(e, { error: 'A section needs a title.' }, '#sections'));
  await db.query('update event_sections set title = $2, body = $3 where id = $1', [sec.id, title, cleanBody(formData.get('body'))]);
  await audit(db, user.id, 'event.section.saved', 'event', e.id, { title });
  redirect(back(e, { notice: `${title} saved.` }, '#sections'));
}

export async function addSection(formData) {
  const { e, user } = await eventOf(formData);
  await ensureSections(db, e.id);
  const title = cleanTitle(formData.get('title'));
  if (!title) redirect(back(e, { error: 'Please give the new section a title.' }, '#sections'));
  const n = (await db.one('select count(*)::int as n, coalesce(max(position), 0) as last from event_sections where event_id = $1', [e.id]));
  if (n.n >= MAX_SECTIONS) redirect(back(e, { error: `An event can have up to ${MAX_SECTIONS} sections.` }, '#sections'));
  await db.query(`insert into event_sections (event_id, kind, position, title, body) values ($1, 'custom', $2, $3, $4)`, [e.id, n.last + 1, title, cleanBody(formData.get('body'))]);
  await audit(db, user.id, 'event.section.added', 'event', e.id, { title });
  redirect(back(e, { notice: `${title} added.` }, '#sections'));
}

export async function deleteSection(formData) {
  const { e, user } = await eventOf(formData);
  const sec = await sectionOf(formData, e);
  if (sec.kind === 'session') redirect(back(e, { error: `The ${SESSION_TITLE} section stays. Clear its text to hide it from the page.` }, '#sections'));
  await db.query('delete from event_sections where id = $1', [sec.id]);
  await audit(db, user.id, 'event.section.removed', 'event', e.id, { title: sec.title });
  redirect(back(e, { notice: `${sec.title} removed.` }, '#sections'));
}

export async function moveSection(formData) {
  const { e } = await eventOf(formData);
  const sec = await sectionOf(formData, e);
  const up = str(formData, 'dir') === 'up';
  const list = await db.rows('select id from event_sections where event_id = $1 order by position, created_at', [e.id]);
  const i = list.findIndex((x) => x.id === sec.id);
  const j = up ? i - 1 : i + 1;
  if (i >= 0 && j >= 0 && j < list.length) {
    [list[i], list[j]] = [list[j], list[i]];
    await db.tx(async (t) => { for (let k = 0; k < list.length; k++) await t.query('update event_sections set position = $2 where id = $1', [list[k].id, k]); });
  }
  redirect(back(e, {}, '#sections'));
}

/* ---------- Taglines, cards heading, venue map link ---------- */

export async function saveTaglines(formData) {
  const { e, user } = await eventOf(formData);
  const lines = [];
  for (let i = 1; i <= MAX_TAGLINES; i++) {
    const t = cleanLine(formData.get(`tagline_${i}`), TAGLINE_MAX);
    if (t) lines.push(t);
  }
  await db.query('update events set taglines = $2 where id = $1', [e.id, lines.join('\n')]);
  await audit(db, user.id, 'event.taglines.saved', 'event', e.id, { count: lines.length });
  redirect(back(e, { notice: lines.length ? 'The taglines are saved.' : 'The taglines were cleared, so none show under the title.' }, '#taglines'));
}

export async function saveCardsHeading(formData) {
  const { e, user } = await eventOf(formData);
  const heading = cleanLine(formData.get('cards_heading'), 80);
  await db.query('update events set cards_heading = $2 where id = $1', [e.id, heading]);
  await audit(db, user.id, 'event.cards.heading', 'event', e.id, {});
  redirect(back(e, { notice: heading ? 'The heading above the cards is saved.' : 'The heading was cleared. The cards show without one.' }, '#cards'));
}

export async function saveMapLink(formData) {
  const { e, user } = await eventOf(formData);
  const link = cleanMapLink(formData.get('map_url'));
  if (link.error) redirect(back(e, { error: link.error }, '#venue-map'));
  await db.query('update events set map_url = $2 where id = $1', [e.id, link.value]);
  await audit(db, user.id, 'event.map.saved', 'event', e.id, { set: !!link.value });
  redirect(back(e, { notice: link.value ? 'The map link is saved. “View on map” and “Open in Maps” now open it.' : 'The map link was removed. Guests get an automatic Google Maps search for the venue.' }, '#venue-map'));
}

/* ---------- Speakers ---------- */

const flag = (formData, name) => ['on', '1', 'true'].includes(String(formData.get(name) ?? ''));

// A picture from the form (the file field called `key`), checked by its first bytes. Returns null when no file was chosen;
// sends the manager back with a message when it is not usable.
async function pickedImage(formData, key, e, hash, { maxBytes, minW, minH, noun }) {
  const file = formData.get(key);
  if (!file || typeof file === 'string' || !file.size) return null;
  if (file.size > maxBytes) redirect(back(e, { error: `That ${noun} is ${(file.size / 1048576).toFixed(1)} MB. Please use one under ${maxBytes / 1048576} MB.` }, hash));
  const buf = Buffer.from(await file.arrayBuffer());
  const info = inspectImage(buf);
  if (!info) redirect(back(e, { error: `Please upload a JPG, PNG or WebP ${noun}.` }, hash));
  if (info.width < minW || info.height < minH) redirect(back(e, { error: `That ${noun} is only ${info.width} × ${info.height} px. Please use one at least ${minW} × ${minH} px.` }, hash));
  return { buf, mime: info.mime };
}
const speakerPhoto = (formData, e, hash, key = 'file') => pickedImage(formData, key, e, hash, { maxBytes: MAX_SPEAKER_BYTES, minW: SPEAKER_MIN_PX, minH: SPEAKER_MIN_PX, noun: 'photo' });
const cardPicture = (formData, key, e, hash) => pickedImage(formData, key, e, hash, { maxBytes: MAX_CARD_IMAGE_BYTES, minW: CARD_IMAGE_MIN_W, minH: CARD_IMAGE_MIN_H, noun: 'picture' });

// The four optional links of a speaker, or a redirect with the first problem found.
function speakerLinks(formData, e, hash) {
  const out = {};
  for (const spec of SPEAKER_LINKS) {
    const r = cleanLink(formData.get(spec.field), spec);
    if (r.error) redirect(back(e, { error: r.error }, hash));
    out[spec.key] = r.value;
  }
  return out;
}

export async function addSpeaker(formData) {
  const { e, user } = await eventOf(formData);
  const name = cleanLine(formData.get('name'), 120);
  if (!name) redirect(back(e, { error: 'Please enter the speaker’s name.' }, '#speakers'));
  const count = await db.one('select count(*)::int as n, coalesce(max(position), 0) as last from event_speakers where event_id = $1', [e.id]);
  if (count.n >= MAX_SPEAKERS) redirect(back(e, { error: `An event can have up to ${MAX_SPEAKERS} speakers.` }, '#speakers'));
  const photo = await speakerPhoto(formData, e, '#speakers');
  const show = flag(formData, 'show_image');
  if (show && !photo) redirect(back(e, { error: 'To show a photo, choose one to upload, or switch “Show photo” off.' }, '#speakers'));
  const l = speakerLinks(formData, e, '#speakers');
  await db.query(
    `insert into event_speakers (event_id, position, name, role, bio, show_image, image_mime, image_data, image_at, linkedin_url, x_url, instagram_url, website_url)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [e.id, count.last + 1, name, cleanLine(formData.get('role'), 160), clean(formData.get('bio'), 1200), show, photo?.mime ?? null, photo?.buf ?? null, photo ? new Date() : null, l.linkedin_url, l.x_url, l.instagram_url, l.website_url]
  );
  await audit(db, user.id, 'event.speaker.added', 'event', e.id, { name });
  redirect(back(e, { notice: `${name} added to the speakers.` }, '#speakers'));
}

async function speakerOf(formData, e) {
  const id = str(formData, 'id');
  const sp = isUuid(id) ? await db.one('select id, name, (image_data is not null) as has_image from event_speakers where id = $1 and event_id = $2', [id, e.id]) : null;
  if (!sp) redirect(back(e, { error: 'That speaker was not found.' }, '#speakers'));
  return sp;
}

export async function saveSpeaker(formData) {
  const { e, user } = await eventOf(formData);
  const sp = await speakerOf(formData, e);
  const here = `#speaker-${sp.id}`;
  const name = cleanLine(formData.get('name'), 120);
  if (!name) redirect(back(e, { error: 'A speaker needs a name.' }, here));
  const photo = await speakerPhoto(formData, e, here);
  const show = flag(formData, 'show_image');
  if (show && !photo && !sp.has_image) redirect(back(e, { error: `To show a photo for ${name}, choose one to upload, or switch “Show photo” off.` }, here));
  const l = speakerLinks(formData, e, here);
  await db.query(
    `update event_speakers set name = $2, role = $3, bio = $4, show_image = $5,
       image_mime = coalesce($6, image_mime), image_data = coalesce($7, image_data), image_at = case when $7::bytea is null then image_at else now() end,
       linkedin_url = $8, x_url = $9, instagram_url = $10, website_url = $11
     where id = $1`,
    [sp.id, name, cleanLine(formData.get('role'), 160), clean(formData.get('bio'), 1200), show, photo?.mime ?? null, photo?.buf ?? null, l.linkedin_url, l.x_url, l.instagram_url, l.website_url]
  );
  await audit(db, user.id, 'event.speaker.saved', 'event', e.id, { name });
  redirect(back(e, { notice: `${name} saved.` }, here));
}

export async function deleteSpeaker(formData) {
  const { e, user } = await eventOf(formData);
  const sp = await speakerOf(formData, e);
  await db.query('delete from event_speakers where id = $1', [sp.id]);
  await audit(db, user.id, 'event.speaker.removed', 'event', e.id, { name: sp.name });
  redirect(back(e, { notice: `${sp.name} removed.` }, '#speakers'));
}

// Moves a row of any ordered list one place up or down and renumbers the list.
async function moveIn(table, e, id, up) {
  const list = await db.rows(`select id from ${table} where event_id = $1 order by position, created_at`, [e.id]);
  const i = list.findIndex((x) => x.id === id);
  const j = up ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await db.tx(async (t) => { for (let k = 0; k < list.length; k++) await t.query(`update ${table} set position = $2 where id = $1`, [list[k].id, k]); });
}

export async function moveSpeaker(formData) {
  const { e } = await eventOf(formData);
  const sp = await speakerOf(formData, e);
  await moveIn('event_speakers', e, sp.id, str(formData, 'dir') === 'up');
  redirect(back(e, {}, `#speaker-${sp.id}`));
}

/* ---------- Cards (two to a row, so always an even number) ---------- */

// Reads one card of a row from the form: its title and text, its optional picture and the switch for it. `have` is true when the card already holds a picture.
async function cardFields(formData, k, e, hash, have) {
  const title = cleanLine(formData.get(`title_${k}`), 100);
  const pic = await cardPicture(formData, `file_${k}`, e, hash);
  const show = flag(formData, `show_image_${k}`);
  if (show && !pic && !have) redirect(back(e, { error: `To show a picture on a card, choose one to upload, or switch “Picture above the title” off.` }, hash));
  return { title, body: clean(formData.get(`body_${k}`), 600), pic, show };
}

export async function addCardRow(formData) {
  const { e, user } = await eventOf(formData);
  const t1 = cleanLine(formData.get('title_a'), 100);
  const t2 = cleanLine(formData.get('title_b'), 100);
  if (!t1 || !t2) redirect(back(e, { error: 'A row has two cards, so both need a title.' }, '#cards'));
  const count = await db.one('select count(*)::int as n, coalesce(max(position), 0) as last from event_cards where event_id = $1', [e.id]);
  if (count.n >= MAX_CARD_ROWS * 2) redirect(back(e, { error: `The page can show up to ${MAX_CARD_ROWS} rows of cards.` }, '#cards'));
  const a = await cardFields(formData, 'a', e, '#cards', false);
  const b = await cardFields(formData, 'b', e, '#cards', false);
  await db.tx(async (t) => {
    const base = count.n ? count.last + 1 : 0;
    for (const [i, c] of [a, b].entries()) {
      await t.query(
        'insert into event_cards (event_id, position, title, body, show_image, image_mime, image_data, image_at) values ($1,$2,$3,$4,$5,$6,$7,$8)',
        [e.id, base + i, c.title, c.body, c.show, c.pic?.mime ?? null, c.pic?.buf ?? null, c.pic ? new Date() : null]
      );
    }
  });
  await audit(db, user.id, 'event.cards.added', 'event', e.id, { titles: [t1, t2] });
  redirect(back(e, { notice: 'A row of two cards was added.' }, '#cards'));
}

async function cardPair(formData, e) {
  const a = str(formData, 'id_a');
  const b = str(formData, 'id_b');
  const rows = isUuid(a) && isUuid(b) ? await db.rows('select id, position, (image_data is not null) as has_image from event_cards where event_id = $1 and id = any($2::uuid[]) order by position', [e.id, [a, b]]) : [];
  if (rows.length !== 2) redirect(back(e, { error: 'That row of cards was not found.' }, '#cards'));
  return rows;
}

export async function saveCardRow(formData) {
  const { e, user } = await eventOf(formData);
  const [first, second] = await cardPair(formData, e);
  const here = `#cards-${first.id}`;
  const mine = { [str(formData, 'id_a')]: 'a', [str(formData, 'id_b')]: 'b' };
  const c1 = await cardFields(formData, mine[first.id], e, here, first.has_image);
  const c2 = await cardFields(formData, mine[second.id], e, here, second.has_image);
  if (!c1.title || !c2.title) redirect(back(e, { error: 'Both cards in a row need a title.' }, here));
  await db.tx(async (t) => {
    for (const [row, c] of [[first, c1], [second, c2]]) {
      await t.query(
        `update event_cards set title = $2, body = $3, show_image = $4,
           image_mime = coalesce($5, image_mime), image_data = coalesce($6, image_data), image_at = case when $6::bytea is null then image_at else now() end
         where id = $1`,
        [row.id, c.title, c.body, c.show, c.pic?.mime ?? null, c.pic?.buf ?? null]
      );
    }
  });
  await audit(db, user.id, 'event.cards.saved', 'event', e.id, { titles: [c1.title, c2.title] });
  redirect(back(e, { notice: 'The cards were saved.' }, here));
}

export async function deleteCardRow(formData) {
  const { e, user } = await eventOf(formData);
  const rows = await cardPair(formData, e);
  await db.query('delete from event_cards where id = any($1::uuid[])', [rows.map((r) => r.id)]);
  await audit(db, user.id, 'event.cards.removed', 'event', e.id, {});
  redirect(back(e, { notice: 'The row of cards was removed.' }, '#cards'));
}

export async function moveCardRow(formData) {
  const { e } = await eventOf(formData);
  const [first] = await cardPair(formData, e);
  const up = str(formData, 'dir') === 'up';
  const list = await db.rows('select id from event_cards where event_id = $1 order by position, created_at', [e.id]);
  const i = list.findIndex((x) => x.id === first.id) - (list.findIndex((x) => x.id === first.id) % 2);
  const j = up ? i - 2 : i + 2;
  if (i >= 0 && j >= 0 && j + 1 < list.length) {
    for (const k of [0, 1]) [list[i + k], list[j + k]] = [list[j + k], list[i + k]];
    await db.tx(async (t) => { for (let k = 0; k < list.length; k++) await t.query('update event_cards set position = $2 where id = $1', [list[k].id, k]); });
  }
  redirect(back(e, {}, `#cards-${first.id}`));
}

/* ---------- FAQs ---------- */

export async function addFaq(formData) {
  const { e, user } = await eventOf(formData);
  const question = cleanLine(formData.get('question'), 240);
  const answer = clean(formData.get('answer'), 2000);
  if (!question || !answer) redirect(back(e, { error: 'Please enter both the question and its answer.' }, '#faqs'));
  const count = await db.one('select count(*)::int as n, coalesce(max(position), 0) as last from event_faqs where event_id = $1', [e.id]);
  if (count.n >= MAX_FAQS) redirect(back(e, { error: `An event can have up to ${MAX_FAQS} questions.` }, '#faqs'));
  await db.query('insert into event_faqs (event_id, position, question, answer) values ($1,$2,$3,$4)', [e.id, count.last + 1, question, answer]);
  await audit(db, user.id, 'event.faq.added', 'event', e.id, { question });
  redirect(back(e, { notice: 'The question was added.' }, '#faqs'));
}

async function faqOf(formData, e) {
  const id = str(formData, 'id');
  const f = isUuid(id) ? await db.one('select id, question from event_faqs where id = $1 and event_id = $2', [id, e.id]) : null;
  if (!f) redirect(back(e, { error: 'That question was not found.' }, '#faqs'));
  return f;
}

export async function saveFaq(formData) {
  const { e, user } = await eventOf(formData);
  const f = await faqOf(formData, e);
  const question = cleanLine(formData.get('question'), 240);
  const answer = clean(formData.get('answer'), 2000);
  if (!question || !answer) redirect(back(e, { error: 'A question needs both its text and an answer.' }, '#faqs'));
  await db.query('update event_faqs set question = $2, answer = $3 where id = $1', [f.id, question, answer]);
  await audit(db, user.id, 'event.faq.saved', 'event', e.id, { question });
  redirect(back(e, { notice: 'The question was saved.' }, `#faq-${f.id}`));
}

export async function deleteFaq(formData) {
  const { e, user } = await eventOf(formData);
  const f = await faqOf(formData, e);
  await db.query('delete from event_faqs where id = $1', [f.id]);
  await audit(db, user.id, 'event.faq.removed', 'event', e.id, { question: f.question });
  redirect(back(e, { notice: 'The question was removed.' }, '#faqs'));
}

export async function moveFaq(formData) {
  const { e } = await eventOf(formData);
  const f = await faqOf(formData, e);
  await moveIn('event_faqs', e, f.id, str(formData, 'dir') === 'up');
  redirect(back(e, {}, `#faq-${f.id}`));
}
