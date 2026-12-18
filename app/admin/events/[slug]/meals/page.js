import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import { Stat } from '@/components/ui.js';
import * as M from '@/app/actions/eventora.js';
import { db } from '@/lib/db.js';
import { minFromEvent, toInput } from '@/lib/format.js';
import { eventPeople, personLabel } from '@/lib/eventtools.js';
import { DIET_LABEL } from '@/lib/formfields.js';
import FilterBar from '@/components/FilterBar.js';
import { MEAL_TYPES, mealActive, mealItems, mealQuery, readMealFilter } from '@/lib/exports.js';

export const dynamic = 'force-dynamic';

export default async function MealsTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'itinerary.manage');
  const f = readMealFilter(sp);
  const filtered = mealActive(f);
  const [meals, [tally], dayRows, people] = await Promise.all([
    mealItems(e, f),
    db.rows('select count(*)::int as n, count(distinct day_no)::int as days, coalesce(sum(expected), 0)::int as plates from event_meals where event_id = $1', [e.id]),
    db.rows('select distinct day_no from event_meals where event_id = $1 order by day_no', [e.id]),
    eventPeople(e.id),
  ]);
  const base = `/admin/events/${e.slug}`;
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
  const days = tally.days;
  const total = tally.plates;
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
        <Stat label="Meals planned" value={tally.n} />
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
        <FilterBar
          idp="ml" active={filtered} clearHref={`${base}/meals`}
          checks={{ label: 'Meals', name: 'meal', options: MEAL_TYPES.map((t) => ({ value: t })), selected: f.meals }}
          fields={[
            { kind: 'select', name: 'day', label: 'Day', value: f.day, options: [{ value: '', label: 'Any day' }, ...dayRows.map((d) => ({ value: String(d.day_no), label: `Day ${d.day_no}` })), ...(f.day && !dayRows.some((d) => String(d.day_no) === f.day) ? [{ value: f.day, label: `Day ${f.day}` }] : [])] },
            { kind: 'date', name: 'from', label: 'From', value: f.from },
            { kind: 'date', name: 'to', label: 'to', value: f.to },
            { kind: 'select', name: 'for', label: 'For', value: f.forWho, options: [{ value: '', label: 'Anyone' }, { value: 'everyone', label: 'Everyone (meals for the whole event)' }, { value: 'guests', label: 'One guest or host (individual meals)' }] },
            { kind: 'text', name: 'q', label: 'Search by guest or host name', value: f.q, placeholder: 'Guest or host name' },
          ]}
          pickLabel="Quick pick for the caterer:"
          picks={dayRows.slice(0, 8).map((d) => ({ label: `Day ${d.day_no}`, href: `${base}/meals?${mealQuery({ ...f, day: String(d.day_no) })}` }))}
          count={filtered ? `${meals.length} of ${tally.n} ${tally.n === 1 ? 'meal' : 'meals'}` : `${meals.length} ${meals.length === 1 ? 'meal' : 'meals'}`}
          downloads={[
            { label: 'Download Excel', href: `${base}/itinerary-export?${mealQuery(f, { section: 'meals', format: 'xlsx' })}`, primary: true },
            { label: 'Download CSV', href: `${base}/itinerary-export?${mealQuery(f, { section: 'meals', format: 'csv' })}` },
            { label: 'Full itinerary (Excel)', href: `${base}/itinerary-export?section=all&format=xlsx` },
          ]}
          note="The file holds exactly the meals listed below, with the filters above. Meals with no date are left out when you pick dates. The Excel file also has a Food preferences sheet for the caterer: what each guest eats and any allergy."
        />
        <table className="tbl-pad fit-c sticky-first wide-tbl">
          <thead><tr><th>Day</th><th>Meal</th><th>For</th><th>Date</th><th>Place</th><th>Menu</th><th>Dietary notes</th><th>Expected</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {meals.map((m) => {
              const fid = `m-${m.id}`;
              return (
                <tr key={m.id}>
                  <td><input form={fid} name="day_no" type="number" min="1" max="60" defaultValue={m.day_no} style={{ width: 70 }} /></td>
                  <td>{mealSelect(fid, m.meal)}</td>
                  <td>{forSelect(fid, m)}</td>
                  <td><input form={fid} name="starts_at" type="date" min={(minFromEvent(e.starts_at, toInput(m.starts_at)) || '').slice(0, 10) || undefined} defaultValue={toInput(m.starts_at).slice(0, 10)} /></td>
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
        {meals.length === 0 ? <div className="empty">{filtered ? 'No meals match these filters. Change them or press Clear filters.' : 'No meals yet. Add the first one below.'}</div> : null}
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
          <div><label htmlFor="m_time">Date</label><input id="m_time" name="starts_at" type="date" min={(minFromEvent(e.starts_at) || '').slice(0, 10) || undefined} /></div>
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
