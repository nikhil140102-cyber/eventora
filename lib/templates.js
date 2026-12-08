// Saved event templates: the setup of one event kept so a new event can start from it.
// Kept out of the "use server" action files on purpose.

import { FEATURES, FEATURE_KEYS, KINDS, eventFeatures, presetFor, writeFeatures } from './features.js';
import { formatOf } from './format.js';
import { seedStandardPlan, FLOW_STAGES } from './plan.js';

const DAY = 86400000;
const utcDay = (d) => {
  const x = new Date(d);
  return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
};
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const VISIBILITY = ['hidden', 'names', 'names_company'];
export const PHASES = ['pre', 'day', 'post'];

// Whatever is stored (an object, or JSON text), made safe to use.
export function cleanSettings(raw) {
  let s = raw;
  if (typeof s === 'string') {
    try { s = JSON.parse(s); } catch { s = {}; }
  }
  s = s && typeof s === 'object' ? s : {};
  const kind = KINDS.some((k) => k.key === s.kind) ? s.kind : 'mice';
  const featureKeys = Array.isArray(s.features) ? s.features.filter((k) => FEATURES.some((f) => f.key === k) || ['travel', 'hotel_flight'].includes(k)) : presetFor(kind);
  const plan = (Array.isArray(s.plan) ? s.plan : []).slice(0, 40).map((st) => ({
    name: clip(st?.name, 120) || 'Stage',
    description: clip(st?.description, 400),
    offset: Number.isInteger(st?.offset) ? st.offset : null,
    priority: [1, 2, 3, 4].includes(st?.priority) ? st.priority : 2,
    tasks: (Array.isArray(st?.tasks) ? st.tasks : []).slice(0, 60).map((t) => ({
      title: clip(t?.title, 200) || 'Task',
      offset: Number.isInteger(t?.offset) ? t.offset : null,
      depends_on: clip(t?.depends_on, 80),
      grp: clip(t?.grp, 80),
      owner: clip(t?.owner, 80),
      module: FEATURE_KEYS.includes(t?.module) ? t.module : '',
    })),
  }));
  const checklist = (Array.isArray(s.checklist) ? s.checklist : []).slice(0, 300).map((c) => ({
    phase: PHASES.includes(c?.phase) ? c.phase : 'pre',
    section: clip(c?.section, 80),
    item: clip(c?.item, 300) || 'Item',
    owner: clip(c?.owner, 80),
  }));
  const capacity = Number.isInteger(s.capacity) && s.capacity >= 0 ? s.capacity : null;
  return {
    kind,
    kind_other: kind === 'other' ? clip(s.kind_other, 80) : '',
    format: formatOf(s.format),
    capacity,
    description: clip(s.description, 4000),
    guest_list_visibility: VISIBILITY.includes(s.guest_list_visibility) ? s.guest_list_visibility : 'names',
    approval_required: s.approval_required === true,
    features: featureKeys,
    plan,
    checklist,
  };
}

// Reads an event's setup. Plan dates are kept as days before or after the event starts, so the plan fits a new date.
export async function templateFromEvent(q, event) {
  const [on, stages, tasks] = await Promise.all([
    eventFeatures(event.id),
    q.rows('select id, name, description, due_on, priority, source from event_stages where event_id = $1 order by position, created_at', [event.id]),
    q.rows('select stage_id, title, due_on, depends_on, grp, owner, module from event_tasks where event_id = $1 order by position, created_at', [event.id]),
  ]);
  const base = event.starts_at ? utcDay(event.starts_at) : null;
  const off = (d) => (d && base != null ? Math.round((utcDay(d) - base) / DAY) : null);
  return cleanSettings({
    kind: event.kind,
    kind_other: event.kind_other,
    format: event.format,
    capacity: event.capacity,
    description: event.description,
    guest_list_visibility: event.guest_list_visibility,
    approval_required: event.approval_required,
    features: FEATURES.filter((f) => on.has(f.key)).map((f) => f.key),
    plan: stages.filter((s) => !String(s.source).startsWith('checklist')).map((s) => ({
      name: s.name,
      description: s.description,
      offset: off(s.due_on),
      priority: s.priority,
      tasks: tasks.filter((t) => t.stage_id === s.id).map((t) => ({ title: t.title, offset: off(t.due_on), depends_on: t.depends_on, grp: t.grp, owner: t.owner, module: t.module })),
    })),
    // The checklist: tasks of the before / event day / after stages.
    checklist: stages.filter((s) => /^checklist_(pre|day|post)$/.test(s.source)).flatMap((s) => tasks.filter((t) => t.stage_id === s.id).map((t) => ({ phase: s.source.slice(10), section: t.grp, item: t.title, owner: t.owner }))),
  });
}

// Gives a new event the features, plan and guest settings of a template. q is db or a transaction client.
export async function applyTemplate(q, eventId, settings, startsAt) {
  await q.query('update events set guest_list_visibility = $2, approval_required = $3 where id = $1', [eventId, settings.guest_list_visibility, settings.approval_required]);
  // Templates saved before the Plan and Checklist became switchable do not list them: the plan is always on, and the checklist when the template has one.
  const keys = new Set(settings.features);
  keys.add('plan');
  if ((settings.checklist || []).length > 0) keys.add('checklist');
  await writeFeatures(q, eventId, [...keys]);
  if (settings.plan.length === 0) {
    const made = await seedStandardPlan(q, eventId);
    await writeChecklist(q, eventId, settings.checklist || []);
    return made;
  }
  const base = startsAt ? utcDay(startsAt) : null;
  const dueOf = (o) => (o != null && base != null ? new Date(base + o * DAY).toISOString().slice(0, 10) : null);
  for (let i = 0; i < settings.plan.length; i++) {
    const s = settings.plan[i];
    const stage = await q.one(
      `insert into event_stages (event_id, name, description, due_on, position, priority) values ($1,$2,$3,$4::date,$5,$6) returning id`,
      [eventId, s.name, s.description, dueOf(s.offset), i + 1, s.priority || 2]
    );
    for (let j = 0; j < s.tasks.length; j++) {
      await q.query(
        `insert into event_tasks (stage_id, event_id, title, due_on, position, depends_on, grp, owner, module) values ($1,$2,$3,$4::date,$5,$6,$7,$8,$9)`,
        [stage.id, eventId, s.tasks[j].title, dueOf(s.tasks[j].offset ?? s.offset), j + 1, s.tasks[j].depends_on || '', s.tasks[j].grp || '', s.tasks[j].owner || '', s.tasks[j].module || '']
      );
    }
  }
  await writeChecklist(q, eventId, settings.checklist || []);
  return true;
}

// Adds the event-flow items (before the event, event day, after) to an event as stages of its plan.
// q is db or a transaction client. A phase that already has its stage gets the items added to it.
export async function writeChecklist(q, eventId, items) {
  let added = 0;
  for (const f of FLOW_STAGES) {
    const mine = items.filter((c) => c.phase === f.phase);
    if (mine.length === 0) continue;
    let stage = await q.one(`select id from event_stages where event_id = $1 and source = $2 limit 1`, [eventId, `checklist_${f.phase}`]);
    if (!stage) {
      stage = await q.one(
        `insert into event_stages (event_id, name, description, position, priority, source)
         values ($1,$2,$3,(select coalesce(max(position),0)+1 from event_stages where event_id = $1),2,$4) returning id`,
        [eventId, f.name, f.description, `checklist_${f.phase}`]
      );
    }
    let pos = (await q.one('select coalesce(max(position),0)::int as n from event_tasks where stage_id = $1', [stage.id])).n;
    for (const c of mine) {
      await q.query(
        `insert into event_tasks (stage_id, event_id, title, grp, owner, position) values ($1,$2,$3,$4,$5,$6)`,
        [stage.id, eventId, c.item, c.section || '', c.owner || '', ++pos]
      );
      added++;
    }
  }
  return added;
}
