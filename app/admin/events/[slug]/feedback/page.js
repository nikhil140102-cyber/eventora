import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import * as A from '@/app/actions/admin.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';

export const dynamic = 'force-dynamic';

export default async function FeedbackTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e, user } = await loadAdminEvent(slug);
  const [manage, results] = await Promise.all([can(user.id, 'feedback.manage', e.id), can(user.id, 'feedback.results', e.id)]);
  if (!manage && !results) return <EventFrame event={e} tab="feedback" sp={sp}><p className="card muted">You do not have access to feedback for this event.</p></EventFrame>;
  const form = await db.one('select * from feedback_forms where event_id = $1', [e.id]);
  const questions = form ? await db.rows('select * from feedback_questions where form_id = $1 order by position', [form.id]) : [];
  const summary = results ? await db.rows('select * from v_feedback_summary where event_id = $1 order by position', [e.id]) : [];
  for (const s of summary.filter((x) => x.kind === 'text')) {
    s.texts = await db.rows(`select text_value from feedback_answers where question_id = $1 and coalesce(text_value,'') <> '' order by id limit 30`, [s.question_id]);
  }
  const replies = form ? (await db.one('select count(*)::int as n from feedback_responses where form_id = $1', [form.id])).n : 0;

  return (
    <EventFrame event={e} tab="feedback" sp={sp}>
      <div className="grid wide-narrow">
        {manage ? (
          <div className="card tight">
            <form action={A.saveFeedbackForm} className="toolbar">
              <Hid eventId={e.id} tab="feedback" />
              <input name="title" defaultValue={form?.title ?? 'Event feedback'} style={{ maxWidth: 280, fontWeight: 600 }} />
              <select name="status" defaultValue={form?.status ?? 'draft'} style={{ width: 'auto' }}><option>draft</option><option>open</option><option>closed</option></select>
              <button className="small" style={{ marginTop: 0 }}>Save form</button>
            </form>
            <table className="tbl-pad sticky-first wide-tbl">
              <thead><tr><th style={{ width: 70 }}>Order</th><th>Question</th><th>Type</th><th className="sticky-act">Actions</th></tr></thead>
              <tbody>
                {questions.map((q) => {
                  const fid = `q-${q.id}`;
                  return (
                    <tr key={q.id}>
                      <td><input form={fid} name="position" type="number" defaultValue={q.position} /></td>
                      <td><input form={fid} name="prompt" defaultValue={q.prompt} /></td>
                      <td className="muted small">{q.kind === 'rating' ? 'Rating 1–5' : 'Free text'}</td>
                      <td className="sticky-act"><div className="stack">
                        <form id={fid} action={A.updateFeedbackQuestion}><Hid eventId={e.id} tab="feedback" id={q.id} /><RowEdit /></form>
                        <form action={A.deleteFeedbackQuestion}><Hid eventId={e.id} tab="feedback" id={q.id} /><Act k="remove" /></form>
                      </div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {questions.length === 0 ? <div className="empty">No questions yet.</div> : null}
            <form action={A.addFeedbackQuestion} className="toolbar" style={{ borderTop: '1px solid var(--line)', borderBottom: 0 }}>
              <Hid eventId={e.id} tab="feedback" />
              <input name="prompt" placeholder="New question" required style={{ flex: 1, minWidth: 200 }} />
              <select name="kind" style={{ width: 'auto' }}><option value="rating">Rating 1 to 5</option><option value="text">Free text</option></select>
              <button className="small secondary" style={{ marginTop: 0 }}>Add question</button>
            </form>
          </div>
        ) : <div />}

        {results ? (
          <div className="card">
            <h2>Results</h2>
            <p className="sub">{replies} {replies === 1 ? 'reply' : 'replies'}</p>
            {summary.length === 0 ? <p className="muted">No questions yet.</p> : null}
            {summary.map((s) => (
              <div key={s.question_id} style={{ marginBottom: 14 }}>
                <b>{s.prompt}</b>
                {s.kind === 'rating' ? (
                  <div className="row" style={{ marginTop: 6 }}>
                    <div className="prog" style={{ flex: 1 }}><i style={{ width: `${s.answers ? (Number(s.avg_rating) / 5) * 100 : 0}%` }} /></div>
                    <span className="small"><b>{s.answers ? s.avg_rating : '–'}</b> / 5 · {s.answers}</span>
                  </div>
                ) : (s.texts.length ? s.texts.map((t, i) => <div key={i} className="muted small" style={{ padding: '4px 0' }}>“{t.text_value}”</div>) : <div className="muted small">No comments yet</div>)}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </EventFrame>
  );
}
