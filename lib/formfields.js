import crypto from 'node:crypto';
import { db } from './db.js';
import { eventFeatures } from './features.js';
import { isEmail } from './format.js';

// The registration form of an event. Name and email are always asked. Phone, company, job title, food preference and allergies are built in
// (they can be hidden or made optional); an event manager can add more questions. The password boxes are not part of this list: they are always shown.
// Not a 'use server' file: nothing here is callable from the browser.

export const KINDS = [
  ['text', 'Short answer'],
  ['longtext', 'Long answer'],
  ['choice', 'Choose one (drop-down)'],
  ['yesno', 'Yes or no tick box'],
  ['number', 'Number'],
  ['date', 'Date'],
];
const KIND_KEYS = ['text', 'longtext', 'email', 'phone', 'number', 'date', 'choice', 'yesno'];
export const SECTION = 'section';
export const kindName = (k) => (KINDS.find((x) => x[0] === k) || { email: ['', 'Email'], phone: ['', 'Phone'], section: ['', 'Section heading'] }[k] || [k, k])[1];

// key, label, kind, options, help, locked (always on and required), default required, default on
export const BUILTIN = [
  { key: 'full_name', label: 'Full name', kind: 'text', locked: true, required: true },
  { key: 'email', label: 'Email', kind: 'email', locked: true, required: true },
  { key: 'phone', label: 'Phone', kind: 'phone', required: false },
  { key: 'company', label: 'Company', kind: 'text', required: false },
  { key: 'job_title', label: 'Job title', kind: 'text', required: false },
  { key: 'diet', label: 'Food preference', kind: 'choice', options: 'Veg\nNon-veg', fixedOptions: true, required: false, meals: true },
  { key: 'allergies', label: 'Allergies or food notes', kind: 'longtext', help: 'For example a nut allergy, or no onion or garlic.', required: false, meals: true },
];
export const builtinOf = (key) => BUILTIN.find((b) => b.key === key) || null;

// How wide a question is on the form: 100, 50 or 25 percent of the row. Blank means the usual width for that kind of question.
export const WIDTHS = [
  [100, '100% (full width)'],
  [50, '50% (half)'],
  [25, '25% (a quarter)'],
];
export const cleanWidth = (v) => { const n = Number(v); return [100, 50, 25].includes(n) ? n : null; };
export const widthOf = (f) => {
  const w = cleanWidth(f.width);
  if (w) return w;
  if (f.kind === SECTION || ['longtext', 'yesno', 'email'].includes(f.kind) || f.field_key === 'full_name') return 100;
  return 50;
};

// The registration form's own settings: the acceptance tick box at the end and the Register button words.
export const DEFAULT_ACCEPT = 'I accept the terms and conditions.';
export const DEFAULT_BUTTON = 'Register';
export const httpLink = (v) => { const t = String(v ?? '').trim().slice(0, 300); return /^https?:\/\/[^\s]+$/i.test(t) ? t : ''; };
export async function loadFormSettings(eventId) {
  const r = await db.one('select accept_on, accept_text, accept_url, button_text from event_form_settings where event_id = $1', [eventId]);
  return {
    accept_on: !!r?.accept_on,
    accept_text: r?.accept_text || DEFAULT_ACCEPT,
    accept_custom: !!r?.accept_text,
    accept_url: r?.accept_url || '',
    button_text: r?.button_text || DEFAULT_BUTTON,
    button_custom: !!r?.button_text,
  };
}

// The form an event has until its manager changes it. Food questions are on when the Meals module is.
export function defaultFields(features) {
  return BUILTIN.map((b, i) => ({
    id: null, field_key: b.key, builtin: true, label: b.label, kind: b.kind, options: b.options || '', help: b.help || '',
    required: !!b.required, enabled: b.meals ? features.has('meals') : true, position: i + 1,
  }));
}

// The fields of an event, in order. Before the manager has opened the builder, this is the default form.
// The food questions are only shown while the Meals module is on. `chosen` is what the manager picked, `enabled` is what guests actually see.
export async function loadFields(eventId, features = null) {
  const rows = await db.rows('select * from event_form_fields where event_id = $1 order by position, created_at', [eventId]);
  const feats = features || (await eventFeatures(eventId));
  if (!rows.length) return defaultFields(feats).map((f) => ({ ...f, chosen: true, meals_off: !!builtinOf(f.field_key)?.meals && !feats.has('meals') }));
  const mealsOn = feats.has('meals');
  return rows.map((r) => {
    const needs = !!r.builtin && !!builtinOf(r.field_key)?.meals;
    return { ...r, chosen: r.enabled, enabled: r.enabled && (!needs || mealsOn), meals_off: needs && !mealsOn };
  });
}

// Called when the Meals module is switched on: the food questions (Veg / Non-veg, allergies) come back on the form.
export async function enableMealQuestions(q, eventId) {
  const keys = BUILTIN.filter((b) => b.meals).map((b) => b.key);
  await q.query('update event_form_fields set enabled = true where event_id = $1 and builtin and field_key = any($2::text[])', [eventId, keys]);
}

// Writes the default form into the table (once) so each question can be edited. Safe to call again.
export async function ensureFields(eventId) {
  const q = db;
  const have = await q.one('select count(*)::int as n from event_form_fields where event_id = $1', [eventId]);
  if (have.n > 0) return;
  const features = await eventFeatures(eventId);
  for (const f of defaultFields(features)) {
    await q.query(
      `insert into event_form_fields (event_id, field_key, builtin, label, kind, options, help, required, enabled, position) values ($1,$2,true,$3,$4,$5,$6,$7,$8,$9) on conflict (event_id, field_key) do nothing`,
      [eventId, f.field_key, f.label, f.kind, f.options, f.help, f.required, builtinOf(f.field_key)?.meals ? true : f.enabled, f.position]
    );
  }
}

export const newKey = () => `c_${crypto.randomBytes(4).toString('hex')}`;
export const cleanKind = (k) => (KIND_KEYS.includes(k) ? k : 'text');
export const cleanOptions = (text) => [...new Set(String(text ?? '').replace(/\r\n/g, '\n').split('\n').map((x) => x.trim().slice(0, 80)).filter(Boolean))].slice(0, 30).join('\n');
export const optionList = (f) => String(f.options || '').split('\n').map((x) => x.trim()).filter(Boolean);

// The name the public form gives each box.
export const inputName = (f) => (['full_name', 'email', 'phone', 'company', 'job_title'].includes(f.field_key) ? f.field_key : `q_${f.field_key}`);

// Reads and checks what was typed. Returns { error } or { values, answers } where values holds name, email, phone, company and job title,
// and answers holds the other questions as { key: { label, value } }.
export function readForm(fields, formData) {
  const values = { full_name: '', email: '', phone: '', company: '', job_title: '' };
  const answers = {};
  for (const f of fields) {
    if (f.kind === SECTION) continue; // a heading asks nothing
    if (!f.enabled && !builtinOf(f.field_key)?.locked) continue;
    const name = inputName(f);
    const raw = f.kind === 'yesno' ? (formData.get(name) ? 'Yes' : '') : String(formData.get(name) ?? '').replace(/\r\n/g, '\n').trim();
    const required = f.required || builtinOf(f.field_key)?.locked;
    if (!raw) {
      if (required) return { error: f.kind === 'yesno' ? `Please tick “${f.label}”.` : `Please fill in “${f.label}”.` };
      if (f.kind === 'yesno' && !(f.field_key in values)) answers[f.field_key] = { label: f.label, value: 'No' };
      continue;
    }
    let v = raw;
    if (f.kind === 'email' && !isEmail(v.toLowerCase())) return { error: 'Please enter a valid email address.' };
    if (f.kind === 'number') {
      if (!Number.isFinite(Number(v))) return { error: `“${f.label}” should be a number.` };
      v = String(Number(v));
    }
    if (f.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: `Please choose a date for “${f.label}”.` };
    if (f.kind === 'choice' && !optionList(f).includes(v)) return { error: `Please choose one of the options for “${f.label}”.` };
    v = v.slice(0, f.kind === 'longtext' ? 1000 : 300);
    if (f.field_key in values) values[f.field_key] = v;
    else answers[f.field_key] = { label: f.label, value: v };
  }
  return { values, answers };
}

// 'Veg' / 'Non-veg' on the form, 'veg' / 'nonveg' on the guest.
export const dietCode = (text) => (/^non/i.test(String(text || '').trim()) ? 'nonveg' : /^veg/i.test(String(text || '').trim()) ? 'veg' : '');
export const DIET_LABEL = { veg: 'Veg', nonveg: 'Non-veg' };
