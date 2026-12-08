import Link from 'next/link';
import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import * as A from '@/app/actions/admin.js';
import { db } from '@/lib/db.js';
import { can } from '@/lib/permissions.js';
import { TASK_STATUS, taskVisible, FLOW_STAGES } from '@/lib/plan.js';
import { FEATURES, eventFeatures } from '@/lib/features.js';
import { IconSelect, DateSelect } from '@/components/PlanControls.js';
import { Person, Plus, Save, StatusIcon, Trash } from '@/components/icons.js';

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const pretty = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

// Shared by the Plan tab (mode="plan") and the Checklist tab (mode="checklist"). Both read the same stages and tasks:
// stages whose source starts with "checklist" (before the event / event day / after the event) belong to the Checklist tab.
export default async function PlanBoard({ params, searchParams, mode = 'plan' }) {
  const isList = mode === 'checklist';
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e, user } = await loadAdminEvent(slug, 'plan.manage');
  const [allStages, everyTask, features] = await Promise.all([
    db.rows('select * from event_stages where event_id = $1 order by position, created_at', [e.id]),
    db.rows('select * from event_tasks where event_id = $1 order by position, created_at', [e.id]),
    eventFeatures(e.id),
  ]);
  const listStages = allStages.filter((s) => String(s.source).startsWith('checklist'));
  // The Checklist tab shows one phase at a time: before the event, on the event day, after the event (plus any other section added by hand).
  const PHASE_TABS = [['pre', 'Before the event'], ['day', 'On the event day'], ['post', 'After the event'], ['extra', 'Other sections']];
  const phaseOf = (s) => (['checklist_pre', 'checklist_day', 'checklist_post'].includes(s.source) ? s.source.slice(10) : 'extra');
  const phaseTabs = PHASE_TABS.filter(([k]) => k !== 'extra' || listStages.some((s) => phaseOf(s) === 'extra'));
  const phase = phaseTabs.some(([k]) => k === sp?.phase) ? sp.phase : 'pre';
  const tabVal = isList ? `checklist:${phase}` : 'plan';
  const stages = isList ? listStages.filter((s) => phaseOf(s) === phase) : allStages.filter((s) => !String(s.source).startsWith('checklist'));
  const mine = new Set(stages.map((s) => s.id));
  const phaseCount = (k) => { const ids = new Set(listStages.filter((s) => phaseOf(s) === k).map((s) => s.id)); const ts = everyTask.filter((t) => ids.has(t.stage_id) && taskVisible(t, features)); return [ts.filter((t) => t.done).length, ts.length]; };
  const allTasks = everyTask.filter((t) => mine.has(t.stage_id));
  // A task tied to a module that is switched off for this event is hidden (and not counted) until the module is back on.
  const tasks = allTasks.filter((t) => taskVisible(t, features));
  const hidden = allTasks.length - tasks.length;
  const byStage = (id) => tasks.filter((t) => t.stage_id === id);
  const total = tasks.length;
  const done = tasks.filter((t) => t.done).length;
  const current = stages.find((s) => byStage(s.id).some((t) => !t.done)) || null;
  const today = new Date().toISOString().slice(0, 10);
  const overdue = tasks.filter((t) => !t.done && t.due_on && day(t.due_on) < today).length;
  const dueSoon = tasks.filter((t) => !t.done && t.due_on && day(t.due_on) >= today && day(t.due_on) <= new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)).length;
  const counts = TASK_STATUS.map(([k, label]) => [k, label, tasks.filter((t) => t.status === k).length]).filter(([, , n]) => n > 0);

  return (
    <EventFrame event={e} tab={mode} sp={sp}>
      {isList && listStages.length > 0 ? (
        <nav className="tabs sub-tabs">
          {phaseTabs.map(([k, label]) => { const [d, n] = phaseCount(k); return <Link key={k} href={`/admin/events/${e.slug}/checklist?phase=${k}`} className={`tab${k === phase ? ' act' : ''}`}>{label}<span className="muted small"> {d}/{n}</span></Link>; })}
        </nav>
      ) : null}
      {(isList ? listStages.length === 0 : stages.length === 0) ? (
        <div className="card empty-plan">
          {isList ? (
            <>
              <h2>Start your checklist</h2>
              <p className="muted">The event-flow list from the manager&apos;s sheet: what to do before the event, on the event day and after the event (registration, follow-ups, what to bring and set up, thank-you and reports). Start from it and change anything.</p>
              <div className="row"><form action={A.addEventFlow}><Hid eventId={e.id} tab={tabVal} /><button>Start the checklist</button></form></div>
            </>
          ) : (
            <>
              <h2>Start your plan</h2>
              <p className="muted">Stages (Plan, Promote, Run, Wrap up) with tasks in each, with a status, a date and who manages each task. Start from the standard plan and change anything.</p>
              <div className="row"><form action={A.startStandardPlan}><Hid eventId={e.id} tab={tabVal} /><button>Use the standard plan</button></form></div>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="plan-top">
            <div>
              <div className="plan-count"><b>{done}</b> of {total} tasks done</div>
              <div className="prog wide"><i style={{ width: `${total ? Math.round((done * 100) / total) : 0}%` }} /></div>
              <div className="chips">{overdue ? <span className="chip st-late">Overdue {overdue}</span> : null}{dueSoon ? <span className="chip st-soon">Due in 7 days {dueSoon}</span> : null}{counts.map(([k, label, n]) => <span key={k} className={`chip st-${k}`}>{label} {n}</span>)}</div>
              {hidden ? <div className="muted small" style={{ marginTop: 6 }}>{hidden} {hidden === 1 ? 'task is' : 'tasks are'} hidden because {hidden === 1 ? 'its module is' : 'their modules are'} switched off in Setup.</div> : null}
              <div className="legend muted small">{TASK_STATUS.map(([k, label]) => <span key={k} className={`st-${k}`}><StatusIcon value={k} size={14} />{label}</span>)}</div>
            </div>
            {!isList ? <ol className="steps">
              {stages.map((s, i) => {
                const ts = byStage(s.id);
                const d = ts.filter((t) => t.done).length;
                const complete = ts.length > 0 && d === ts.length;
                return (
                  <li key={s.id} className={complete ? 'done' : current?.id === s.id ? 'now' : ''}>
                    <span className="dotn">{complete ? '✓' : i + 1}</span>
                    <b>{s.name}</b>
                    <small>{d}/{ts.length}{s.due_on ? ` · ${pretty(s.due_on)}` : ''}</small>
                  </li>
                );
              })}
            </ol> : null}
          </div>

          {stages.length === 0 ? <div className="card empty">Nothing in this part of the checklist yet. Add a section below.</div> : null}
          {stages.map((s, i) => {
            const ts = byStage(s.id);
            const d = ts.filter((t) => t.done).length;
            const fid = `st-${s.id}`;
            return (
              <section key={s.id} className="card stage">
                <div className="stage-head">
                  <span className="dotn big">{i + 1}</span>
                  <div className="stage-fields">
                    <input form={fid} name="name" defaultValue={s.name} className="stage-name" aria-label="Stage name" />
                    <input form={fid} name="description" defaultValue={s.description} placeholder="What this stage is for" aria-label="Description" />
                  </div>
                  {/* Priority, stage due date and order are kept (hidden) so saving a stage never changes them. */}
                  <input form={fid} name="priority" type="hidden" defaultValue={s.priority} />
                  <input form={fid} name="due_on" type="hidden" defaultValue={day(s.due_on)} />
                  <input form={fid} name="position" type="hidden" defaultValue={s.position} />
                  <form id={fid} action={A.updateStage}><Hid eventId={e.id} tab={tabVal} id={s.id} /><button className="small ib" aria-label="Save stage" title="Save stage"><Save /></button></form>
                  <form action={A.deleteStage}><Hid eventId={e.id} tab={tabVal} id={s.id} /><button className="small danger ib" aria-label="Remove stage" title="Remove stage" data-confirm="The stage and every task inside it are deleted." data-confirm-label="Remove stage"><Trash /></button></form>
                </div>
                <div className="stage-prog"><div className="prog"><i style={{ width: `${ts.length ? Math.round((d * 100) / ts.length) : 0}%` }} /></div><span className="muted small">{d} of {ts.length} done</span></div>

                {ts.map((t) => {
                  const tf = `t-${t.id}`;
                  const late = !t.done && t.due_on && day(t.due_on) < today;
                  return (
                    <div key={t.id} className={`task${t.done ? ' is-done' : ''}`}>
                      <form action={A.toggleTask}><Hid eventId={e.id} tab={tabVal} id={t.id} /><button className={`check${t.done ? ' on' : ''}`} aria-label={t.done ? 'Mark as not done' : 'Mark as done'}>{t.done ? '✓' : ''}</button></form>
                      <input form={tf} name="title" defaultValue={t.title} className="task-title" aria-label="Task" />
                      <IconSelect kind="status" form={tf} name="status" defaultValue={t.status} options={TASK_STATUS} label="Status" />
                      {isList ? <input form={tf} name="depends_on" type="hidden" defaultValue={t.depends_on} /> : <input form={tf} name="depends_on" defaultValue={t.depends_on} aria-label="Dependency" placeholder="Dependency" title="Dependency (client, vendor...)" className="task-dep dep-box" />}
                      <span className="dep who-in" title="Managed by (a person or a team)"><Person /><input form={tf} name="owner" defaultValue={t.owner} aria-label="Managed by" placeholder="Managed by" className="task-dep" /></span>
                      <DateSelect form={tf} name="due_on" defaultValue={day(t.due_on)} late={!!late} />
                      <form id={tf} action={A.updateTask}><Hid eventId={e.id} tab={tabVal} id={t.id} /><button className="small secondary ib" aria-label="Save task" title="Save task"><Save /></button></form>
                      <form action={A.deleteTask}><Hid eventId={e.id} tab={tabVal} id={t.id} /><button className="small danger ib" aria-label="Remove task" title="Remove task"><Trash /></button></form>
                      <input form={tf} name="grp" type="hidden" defaultValue={t.grp} />
                      <input form={tf} name="module" type="hidden" defaultValue={t.module} />
                    </div>
                  );
                })}

                <form action={A.addTask} className="task add">
                  <Hid eventId={e.id} tab={tabVal} extra={{ stage_id: s.id }} />
                  <span className="check ghost">+</span>
                  <input name="title" placeholder="Add a task" aria-label="New task" required className="task-title" />
                  {isList ? null : <input name="depends_on" aria-label="Dependency" placeholder="Dependency" title="Dependency (client, vendor...)" className="task-dep dep-box" />}
                  <span className="dep who-in" title="Managed by (a person or a team)"><Person /><input name="owner" aria-label="Managed by" placeholder="Managed by" className="task-dep" /></span>
                  <DateSelect name="due_on" defaultValue="" />
                  <button className="small ib" aria-label="Add task" title="Add task"><Plus /></button>
                </form>
              </section>
            );
          })}
        </>
      )}

      <form action={A.addStage} className="card">
        <h2>{isList ? 'Add a section to the checklist' : 'Add a stage'}</h2>
        <Hid eventId={e.id} tab={tabVal} />
        <div className="form-grid">
          <div><label htmlFor="g_name">{isList ? 'Section name' : 'Stage name'}</label><input id="g_name" name="name" required placeholder="e.g. Sponsors" /></div>
          <div><label htmlFor="g_desc">What it is for</label><input id="g_desc" name="description" /></div>
          <input name="priority" type="hidden" defaultValue="2" />
          <div><label htmlFor="g_due">Due</label><input id="g_due" name="due_on" type="date" /></div>
        </div>
        <button>{isList ? 'Add section' : 'Add stage'}</button>
      </form>

    </EventFrame>
  );
}
