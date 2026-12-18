'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FeatureIcon, Plus } from '@/components/icons.js';
import { MEAL_TYPES } from '@/lib/meals.js';
import { OCCUPANCY, STATUS_LABEL } from '@/lib/bookstatus.js';

// "Add" for Cab, Flight, Stay and hotel and Meals. Step 1 asks what you are adding (tick one or more); step 2 shows one set of
// fields for each ticked kind, with one guest or host chosen once at the top. Cab, Flight and Stay need a guest or host; a meal can also be for Everyone.
// Save adds an entry for every ticked kind together.
// The form is always in the page (hidden until used); fields of kinds that are not ticked are switched off so they are not sent.
export default function TripEntryModal({ action, eventId, tab = 'travel', view, people, kinds, copy, statuses, initial }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [picked, setPicked] = useState(initial ? [initial] : []);
  const [mounted, setMounted] = useState(false);
  const [who, setWho] = useState('');
  const box = useRef(null);
  useEffect(() => { setMounted(true); }, []);

  const close = () => { setOpen(false); setStep(1); };
  useEffect(() => {
    const el = box.current; if (!el) return undefined;
    const done = () => setTimeout(() => { setOpen(false); setStep(1); }, 0);
    el.addEventListener('submit', done); return () => el.removeEventListener('submit', done);
  }, [mounted]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); setStep(1); } };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open]);

  const toggle = (k) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const order = kinds.map((k) => k.key).filter((k) => picked.includes(k));
  const needGuest = order.some((k) => k !== 'meals');
  // "Everyone" is only for meals: if a cab, flight or stay is ticked as well, the person has to be chosen.
  useEffect(() => { if (needGuest && who === 'all') setWho(''); }, [needGuest, who]);

  const layer = (
      <div ref={box} className="modal-back" style={open ? undefined : { display: 'none' }} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div className="modal" role="dialog" aria-modal="true" aria-label="Add an entry">
          <div className="modal-head"><b>{step === 1 ? 'What are you adding?' : 'Add an entry'}</b><button type="button" className="ib small secondary" aria-label="Close" onClick={close}>×</button></div>
          <form id="trip-add" action={action}>
            <input type="hidden" name="event_id" value={eventId} />
            <input type="hidden" name="tab" value={tab} />
            <input type="hidden" name="view" value={view} />

            <div className="modal-body" style={step === 1 ? undefined : { display: 'none' }}>
              <p className="muted small" style={{ margin: '0 0 10px' }}>Tick one or more. You fill in the details for each next.</p>
              <div className="fgrid">
                {kinds.map((k) => (
                  <label key={k.key} className="fcard">
                    <input type="checkbox" name="kinds" value={k.key} checked={picked.includes(k.key)} onChange={() => toggle(k.key)} />
                    <span className="fc-ico"><FeatureIcon name={k.key} /></span>
                    <span className="fc-txt"><b>{k.label}</b><small>{k.note}</small></span>
                    <i className="fc-sw" aria-hidden="true" />
                  </label>
                ))}
              </div>
            </div>

            <div className="modal-body" style={step === 2 ? undefined : { display: 'none' }}>
              <div className="modal-fields">
                <div className="modal-field wide">
                  <label htmlFor="trip-guest">{needGuest ? 'Guest or host' : 'Guest or host (or everyone)'}</label>
                  <select id="trip-guest" name="guest_id" required value={who} onChange={(e) => setWho(e.target.value)}>
                    <option value="" disabled>{needGuest ? 'Choose a guest or host' : 'Choose a guest, a host or Everyone'}</option>
                    {needGuest ? null : <option value="all">Everyone (the whole event)</option>}
                    {people.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                  </select>
                </div>
              </div>
              {kinds.map((k) => {
                const on = picked.includes(k.key);
                const c = copy[k.key];
                const n = (f) => `${k.key}__${f}`;
                const id = (f) => `trip-${k.key}-${f}`;
                if (k.key === 'meals') {
                  return (
                    <fieldset key={k.key} className="trip-set" disabled={!on} style={on ? undefined : { display: 'none' }}>
                      <legend><FeatureIcon name="meals" width={16} height={16} /> {k.label}</legend>
                      <div className="modal-fields">
                        <div className="modal-field"><label htmlFor={id('day')}>Day</label><input id={id('day')} name={n('day_no')} type="number" min="1" max="60" defaultValue="1" /></div>
                        <div className="modal-field"><label htmlFor={id('meal')}>Meal</label><select id={id('meal')} name={n('meal')} defaultValue="Lunch">{MEAL_TYPES.map((m) => <option key={m}>{m}</option>)}</select></div>
                        <div className="modal-field"><label htmlFor={id('time')}>Date</label><input id={id('time')} name={n('starts_at')} type="date" /></div>
                        <div className="modal-field"><label htmlFor={id('place')}>Place</label><input id={id('place')} name={n('place')} placeholder="Poolside lawn" /></div>
                        <div className="modal-field wide"><label htmlFor={id('menu')}>Menu</label><input id={id('menu')} name={n('menu')} placeholder="Welcome drink, live chaat counter, thali, dessert" /></div>
                        <div className="modal-field"><label htmlFor={id('diet')}>Dietary notes</label><input id={id('diet')} name={n('dietary')} placeholder="Jain, vegan, nut allergy..." /></div>
                        <div className="modal-field"><label htmlFor={id('exp')}>Expected</label><input id={id('exp')} name={n('expected')} type="number" min="0" /></div>
                      </div>
                    </fieldset>
                  );
                }
                return (
                  <fieldset key={k.key} className="trip-set" disabled={!on} style={on ? undefined : { display: 'none' }}>
                    <legend><FeatureIcon name={k.key} width={16} height={16} /> {k.label}</legend>
                    <div className="modal-fields">
                      <div className="modal-field"><label htmlFor={id('provider')}>{c.provider}</label><input id={id('provider')} name={n('provider')} placeholder={c.pPh} /></div>
                      <div className="modal-field"><label htmlFor={id('ref')}>{c.ref}</label><input id={id('ref')} name={n('reference')} placeholder={c.rPh} /></div>
                      <div className="modal-field"><label htmlFor={id('from')}>{c.from}</label><input id={id('from')} name={n('starts_at')} type="datetime-local" /></div>
                      <div className="modal-field"><label htmlFor={id('to')}>{c.to}</label><input id={id('to')} name={n('ends_at')} type="datetime-local" /></div>
                      {k.key === 'flight' ? (
                        <>
                          <div className="modal-field"><label htmlFor={id('fc')}>From city (boarding)</label><input id={id('fc')} name={n('from_place')} placeholder="Delhi" /></div>
                          <div className="modal-field"><label htmlFor={id('tc')}>To city (arrival)</label><input id={id('tc')} name={n('to_place')} placeholder="Mumbai" /></div>
                        </>
                      ) : null}
                      {k.key === 'hotel' ? (
                        <div className="modal-field"><label htmlFor={id('occ')}>Occupancy</label><select id={id('occ')} name={n('occupancy')} defaultValue=""><option value="">Not set</option>{OCCUPANCY.map((o) => <option key={o}>{o}</option>)}</select></div>
                      ) : null}
                      {k.key === 'cab' ? (
                        <>
                          <div className="modal-field"><label htmlFor={id('fp')}>Pick up from</label><input id={id('fp')} name={n('from_place')} placeholder="Airport, hotel..." /></div>
                          <div className="modal-field"><label htmlFor={id('tp')}>Drop at</label><input id={id('tp')} name={n('to_place')} placeholder="Venue, hotel..." /></div>
                          <div className="modal-field"><label htmlFor={id('dn')}>Driver name (optional)</label><input id={id('dn')} name={n('driver_name')} /></div>
                          <div className="modal-field"><label htmlFor={id('dp')}>Driver phone (optional)</label><input id={id('dp')} name={n('driver_phone')} inputMode="tel" /></div>
                          <div className="modal-field"><label htmlFor={id('vn')}>Vehicle number (optional)</label><input id={id('vn')} name={n('vehicle_no')} placeholder="RJ14 AB 1234" /></div>
                        </>
                      ) : null}
                      <div className="modal-field"><label htmlFor={id('status')}>Status</label><select id={id('status')} name={n('status')} defaultValue="booked">{statuses.map((st) => <option key={st} value={st}>{STATUS_LABEL[st] || st}</option>)}</select></div>
                      <div className="modal-field wide"><label htmlFor={id('details')}>{c.details}</label><textarea id={id('details')} name={n('details')} style={{ minHeight: 64 }} placeholder={c.dPh} /></div>
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </form>
          <div className="modal-actions">
            {step === 1 ? (
              <>
                <button key="cancel" type="button" className="secondary" onClick={close}>Cancel</button>
                <button key="next" type="button" disabled={order.length === 0} onClick={() => setStep(2)}>Next</button>
              </>
            ) : (
              <>
                <button key="back" type="button" className="secondary" onClick={() => setStep(1)}>Back</button>
                <button key="save" type="submit" form="trip-add">Save {order.length > 1 ? `${order.length} entries` : 'entry'}</button>
              </>
            )}
          </div>
        </div>
      </div>
  );

  return (
    <>
      <button type="button" className="small add-btn" onClick={() => { setPicked(initial ? [initial] : []); setWho(''); setStep(1); setOpen(true); }}><Plus /> Add an entry</button>
      {mounted ? createPortal(layer, document.body) : layer}
    </>
  );
}
