import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import { Stat } from '@/components/ui.js';
import * as M from '@/app/actions/eventora.js';
import { db } from '@/lib/db.js';
import { toInput } from '@/lib/format.js';
import { eventPeople, personLabel } from '@/lib/eventtools.js';
import { DIET_LABEL } from '@/lib/formfields.js';

export const dynamic = 'force-dynamic';
const MEAL_TYPES = ['Breakfast', 'Lunch', 'High tea', 'Cocktails', 'Dinner', 'Snacks', 'Other'];

export default async function MealsTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'itinerary.manage');
  const [meals, people] = await Promise.all([
    db.rows(
      `select m.*, g.full_name as guest_name, g.email as guest_email, g.side as guest_side from event_meals m left join guests g on g.id = m.guest_id
        where m.event_id = $1 order by m.day_no, m.starts_at nulls last, m.position`,
      [e.id]
    ),
    eventPeople(e.id),
  ]);
  // Who a meal is for: the whole event, or one guest or host. A person who is no longer on the attending list is still shown for the meals already made for them.
  const forSelect = (id, m) => {
    const known = !m?.guest_id || people.some((p) => p.id === m.guest_id);
    return (
      <select form={id} name="guest_id" defaultValue={m?.guest_id || 'all'} aria-label="Meal is for">
        <option value="all">Everyone</option>
        {known ? null : <option value={m.guest_id}>{personLabel({ full_name: m.guest_name, email: m.guest_email, side: m.guest_side })}</option>}
        {people.map((p) => <option key={p.id} value={p.id}>{personLabel(p)}</option>)}
      </select>
    );
  };
  const days = new Set(meals.map((m) => m.day_no)).size;
  const total = meals.reduce((n, m) => n + (m.expected || 0), 0);
  const guests = await db.rows(`select full_name, diet, food_notes from guests where event_id = $1 order by lower(full_name)`, [e.id]);
  const veg = guests.filter((g) => g.diet === 'veg').length;
  const nonveg = guests.filter((g) => g.diet === 'nonveg').length;
  const notes = guests.filter((g) => g.food_notes);
  const mealSelect = (id, value) => (
    <select form={id} name="meal" defaultValue={value}>{MEAL_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
  );
  return (
    <EventFrame event={e} tab="meals" sp={sp}>
      <div className="grid stats">
        <Stat label="Meals planned" value={meals.length} />
        <Stat label="Days covered" value={days} />
        <Stat label="Plates expected" value={total || '–'} note={total ? 'across all meals' : 'add expected numbers'} />
      </div>
      <div className="card">
        <h2>Guest food preferences</h2>
        <p className="muted small">Guests choose Veg or Non-veg and write any allergy when they register or from the Meals tab in their portal. Share this with the caterer.</p>
        {guests.length === 0 ? <div className="empty">No guests yet. Preferences appear here once guests are on the list.</div> : (
          <>
            <div className="statrow">
              <div className="mini"><b>{veg}</b><span>Veg</span></div>
              <div className="mini"><b>{nonveg}</b><span>Non-veg</span></div>
              <div className="mini"><b>{guests.length - veg - nonveg}</b><span>Not told yet</span></div>
              <div className="mini"><b>{notes.length}</b><span>Allergy or food notes</span></div>
            </div>
            {notes.length ? (
              <table className="tbl-pad fit">
                <thead><tr><th>Guest</th><th>Food</th><th>Allergy or note</th></tr></thead>
                <tbody>{notes.map((g, i) => <tr key={i}><td><b>{g.full_name}</b></td><td>{DIET_LABEL[g.diet] || 'Not told'}</td><td style={{ whiteSpace: 'pre-wrap' }}>{g.food_notes}</td></tr>)}</tbody>
              </table>
            ) : <p className="muted small" style={{ marginBottom: 0 }}>Nobody has written an allergy or food note yet.</p>}
          </>
        )}
      </div>
      <div className="card tight">
        <div className="toolbar"><b>Meals</b><span className="muted small">One row per meal. A meal is for everyone or for one guest or host; guests see their own meals and the ones for everyone, with the time, the place and the menu, in their portal.</span></div>
        <table className="tbl-pad fit-c sticky-first wide-tbl">
          <thead><tr><th>Day</th><th>Meal</th><th>For</th><th>Time</th><th>Place</th><th>Menu</th><th>Dietary notes</th><th>Expected</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {meals.map((m) => {
              const fid = `m-${m.id}`;
              return (
                <tr key={m.id}>
                  <td><input form={fid} name="day_no" type="number" min="1" max="60" defaultValue={m.day_no} style={{ width: 70 }} /></td>
                  <td>{mealSelect(fid, m.meal)}</td>
                  <td>{forSelect(fid, m)}</td>
                  <td><input form={fid} name="starts_at" type="datetime-local" defaultValue={toInput(m.starts_at)} /></td>
                  <td><input form={fid} name="place" defaultValue={m.place} /></td>
                  <td style={{ minWidth: 240 }}><input form={fid} name="menu" defaultValue={m.menu} /></td>
                  <td><input form={fid} name="dietary" defaultValue={m.dietary} placeholder="Jain, vegan, nut allergy..." /></td>
                  <td><input form={fid} name="expected" type="number" min="0" defaultValue={m.expected ?? ''} style={{ width: 90 }} /></td>
                  <td className="sticky-act"><div className="stack">
                    <form id={fid} action={M.updateMeal}><Hid eventId={e.id} tab="meals" id={m.id} /><RowEdit /></form>
                    <form action={M.deleteMeal}><Hid eventId={e.id} tab="meals" id={m.id} /><Act k="remove" /></form>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {meals.length === 0 ? <div className="empty">No meals yet. Add the first one below.</div> : null}
      </div>
      <form action={M.addMeal} className="card">
        <h2>Add a meal</h2>
        <Hid eventId={e.id} tab="meals" />
        <div className="form-grid">
          <div><label htmlFor="m_day">Day</label><input id="m_day" name="day_no" type="number" min="1" max="60" defaultValue="1" /></div>
          <div><label htmlFor="m_meal">Meal</label><select id="m_meal" name="meal" defaultValue="Lunch">{MEAL_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
          <div><label htmlFor="m_for">For (guest, host or everyone)</label>
            <select id="m_for" name="guest_id" defaultValue="all"><option value="all">Everyone (the whole event)</option>{people.map((p) => <option key={p.id} value={p.id}>{personLabel(p)}</option>)}</select>
          </div>
          <div><label htmlFor="m_time">Time</label><input id="m_time" name="starts_at" type="datetime-local" /></div>
          <div><label htmlFor="m_place">Place</label><input id="m_place" name="place" placeholder="Poolside lawn" /></div>
          <div className="span-2"><label htmlFor="m_menu">Menu</label><input id="m_menu" name="menu" placeholder="Welcome drink, live chaat counter, thali, dessert" /></div>
          <div><label htmlFor="m_diet">Dietary notes</label><input id="m_diet" name="dietary" /></div>
          <div><label htmlFor="m_exp">Expected</label><input id="m_exp" name="expected" type="number" min="0" /></div>
        </div>
        <button>Add meal</button>
      </form>
    </EventFrame>
  );
}
