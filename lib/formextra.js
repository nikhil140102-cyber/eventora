import { loadFields, inputName, optionList } from './formfields.js';

// The event's own registration questions (the ones its manager added), as extra columns and boxes on the Registrations, Guests and Hosts tabs.
// The standard questions (phone, company, job title, food, allergies) already have their own columns. Not a 'use server' file.

export async function extraQuestions(eventId) {
  const fields = await loadFields(eventId);
  return fields.filter((f) => !f.builtin && f.kind !== 'section' && f.enabled);
}

// What was typed into the extra boxes of a row or form: answers to set, and the keys to clear (left blank).
export function readExtra(questions, formData) {
  const set = {};
  const clear = [];
  for (const f of questions) {
    const name = inputName(f);
    let v = f.kind === 'yesno' ? (formData.get(name) ? 'Yes' : 'No') : String(formData.get(name) ?? '').replace(/\r\n/g, '\n').trim();
    if (f.kind === 'choice' && v && !optionList(f).includes(v)) v = '';
    if (f.kind === 'number' && v && !Number.isFinite(Number(v))) v = '';
    if (f.kind === 'date' && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) v = '';
    v = v.slice(0, f.kind === 'longtext' ? 1000 : 300);
    if (v) set[f.field_key] = { label: f.label, value: v };
    else clear.push(f.field_key);
  }
  return { set, clear };
}

// SQL piece: merge what was typed into a jsonb answers column. params: the clear list and the set object, both as JSON text.
export const MERGE_ANSWERS = (col, clearParam, setParam) =>
  `(${col} - (select coalesce(array_agg(x), '{}'::text[]) from jsonb_array_elements_text(${clearParam}::jsonb) x)) || ${setParam}::jsonb`;
