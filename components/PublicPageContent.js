import { Hid } from '@/components/EventFrame.js';
import * as P from '@/app/actions/publicpage.js';
import { db } from '@/lib/db.js';
import { MAX_CARD_ROWS, MAX_FAQS, MAX_SPEAKERS, cardRows, initials, loadCards, loadFaqs, loadSpeakers } from '@/lib/pagecontent.js';

// Speakers, cards and questions for the public page, edited under Details > Public page. A block with nothing in it is not shown on the page.
function Move({ action, eventId, id, extra = {}, first, last, label }) {
  return (
    <div className="pp-seccontrols">
      <form action={action}><Hid eventId={eventId} tab="public" id={id} extra={{ ...extra, dir: 'up' }} /><button className="secondary small ib" title="Move up" disabled={first} aria-label={`Move ${label} up`}>↑</button></form>
      <form action={action}><Hid eventId={eventId} tab="public" id={id} extra={{ ...extra, dir: 'down' }} /><button className="secondary small ib" title="Move down" disabled={last} aria-label={`Move ${label} down`}>↓</button></form>
    </div>
  );
}

export default async function PublicPageContent({ event: e }) {
  const [speakers, cards, faqs] = await Promise.all([loadSpeakers(db, e.id), loadCards(db, e.id), loadFaqs(db, e.id)]);
  const rows = cardRows(cards);

  return (
    <>
      <section className="card pp-card" id="speakers">
        <h2>Speakers</h2>
        <p className="muted small">People who speak or host. The block appears on the public page once you add someone. Each speaker has a <b>Show photo</b> switch: on shows the uploaded photo, off shows a simple badge with their initials.</p>
        <div className="pp-secs">
          {speakers.map((sp, i) => (
            <div key={sp.id} className="pp-secbox" id={`speaker-${sp.id}`}>
              <form action={P.saveSpeaker} className="pp-secform">
                <Hid eventId={e.id} tab="public" id={sp.id} />
                <div className="pp-spk">
                  <span className="pp-spkpic" aria-hidden="true">{sp.show_image && sp.has_image ? <img src={`/e/${e.slug}/speaker/${sp.id}?v=${new Date(sp.image_at).getTime()}`} alt="" /> : initials(sp.name)}</span>
                  <div className="pp-spkfields">
                    <div className="pp-l"><label htmlFor={`sn-${sp.id}`}>Name</label><input id={`sn-${sp.id}`} name="name" defaultValue={sp.name} maxLength={120} required /></div>
                    <div className="pp-l"><label htmlFor={`sr-${sp.id}`}>Role or company</label><input id={`sr-${sp.id}`} name="role" defaultValue={sp.role} maxLength={160} placeholder="For example: Head of Design, Acme" /></div>
                  </div>
                </div>
                <div className="pp-o"><label htmlFor={`sbio-${sp.id}`}>About the speaker</label><textarea id={`sbio-${sp.id}`} name="bio" rows={3} maxLength={1200} defaultValue={sp.bio} /></div>
                <div className="pp-t">
                  <label className="tog"><input type="checkbox" name="show_image" defaultChecked={sp.show_image} /><i /> Show photo</label>
                  <div className="pp-file"><label htmlFor={`sf-${sp.id}`}>{sp.has_image ? 'Replace photo' : 'Photo'}</label><input id={`sf-${sp.id}`} type="file" name="file" accept="image/jpeg,image/png,image/webp" /></div>
                  <button className="small">Save</button>
                </div>
              </form>
              <div className="pp-seccontrols-wrap">
                <Move action={P.moveSpeaker} eventId={e.id} id={sp.id} first={i === 0} last={i === speakers.length - 1} label={sp.name} />
                <form action={P.deleteSpeaker}><Hid eventId={e.id} tab="public" id={sp.id} /><button className="danger small ib" title="Remove this speaker" aria-label={`Remove ${sp.name}`} data-confirm="The speaker and their photo are removed from the public page." data-confirm-label="Remove speaker" data-confirm-title={`Remove ${sp.name}?`}>✕</button></form>
              </div>
            </div>
          ))}
        </div>
        {speakers.length < MAX_SPEAKERS ? (
          <form action={P.addSpeaker} className="pp-add">
            <h3>Add a speaker</h3>
            <Hid eventId={e.id} tab="public" />
            <div className="pp-addgrid">
              <div><label htmlFor="spk_name">Name</label><input id="spk_name" name="name" maxLength={120} required /></div>
              <div><label htmlFor="spk_role">Role or company</label><input id="spk_role" name="role" maxLength={160} /></div>
              <div className="pp-wide"><label htmlFor="spk_bio">About the speaker</label><textarea id="spk_bio" name="bio" rows={3} maxLength={1200} /></div>
            </div>
            <div className="pp-t">
              <label className="tog"><input type="checkbox" name="show_image" /><i /> Show photo</label>
              <div className="pp-file"><label htmlFor="spk_file">Photo (JPG, PNG or WebP, up to 2 MB)</label><input id="spk_file" type="file" name="file" accept="image/jpeg,image/png,image/webp" /></div>
              <button>Add speaker</button>
            </div>
          </form>
        ) : <p className="muted small">An event can have up to {MAX_SPEAKERS} speakers.</p>}
      </section>

      <section className="card pp-card" id="cards">
        <h2>Cards</h2>
        <p className="muted small">Short highlight cards, <b>two to a row</b>, so there is always an even number. You add, move and remove them a row at a time. Nothing shows on the public page until you add a row.</p>
        <div className="pp-secs">
          {rows.map(([a, b], i) => (
            <div key={a.id} className="pp-secbox" id={`cards-${a.id}`}>
              <form action={P.saveCardRow} className="pp-secform">
                <Hid eventId={e.id} tab="public" extra={{ id_a: a.id, id_b: b.id }} />
                <div className="pp-pair">
                  {[['a', a], ['b', b]].map(([k, c]) => (
                    <div key={k} className="pp-half">
                      <div className="pp-l"><label htmlFor={`ct-${c.id}`}>Card title</label><input id={`ct-${c.id}`} name={`title_${k}`} defaultValue={c.title} maxLength={100} required /></div>
                      <div className="pp-o"><label htmlFor={`cb-${c.id}`}>Text</label><textarea id={`cb-${c.id}`} name={`body_${k}`} rows={3} maxLength={600} defaultValue={c.body} /></div>
                    </div>
                  ))}
                </div>
                <div className="pp-t"><button className="small">Save row</button></div>
              </form>
              <div className="pp-seccontrols-wrap">
                <Move action={P.moveCardRow} eventId={e.id} extra={{ id_a: a.id, id_b: b.id }} first={i === 0} last={i === rows.length - 1} label="this row of cards" />
                <form action={P.deleteCardRow}><Hid eventId={e.id} tab="public" extra={{ id_a: a.id, id_b: b.id }} /><button className="danger small ib" title="Remove this row of two cards" aria-label="Remove this row of cards" data-confirm="Both cards in this row are removed from the public page." data-confirm-label="Remove row" data-confirm-title="Remove this row of cards?">✕</button></form>
              </div>
            </div>
          ))}
        </div>
        {rows.length < MAX_CARD_ROWS ? (
          <form action={P.addCardRow} className="pp-add">
            <h3>Add a row of two cards</h3>
            <Hid eventId={e.id} tab="public" />
            <div className="pp-pair">
              {['a', 'b'].map((k) => (
                <div key={k} className="pp-half">
                  <div><label htmlFor={`card_title_${k}`}>Card {k === 'a' ? 'one' : 'two'} title</label><input id={`card_title_${k}`} name={`title_${k}`} maxLength={100} required /></div>
                  <div><label htmlFor={`card_body_${k}`}>Text</label><textarea id={`card_body_${k}`} name={`body_${k}`} rows={3} maxLength={600} /></div>
                </div>
              ))}
            </div>
            <div className="pp-t"><button>Add row</button></div>
          </form>
        ) : <p className="muted small">The page shows up to {MAX_CARD_ROWS} rows of cards.</p>}
      </section>

      <section className="card pp-card" id="faqs">
        <h2>Questions and answers (FAQs)</h2>
        <p className="muted small">Common questions guests ask. They appear on the public page as a list that opens on a click, once you add the first one.</p>
        <div className="pp-secs">
          {faqs.map((f, i) => (
            <div key={f.id} className="pp-secbox" id={`faq-${f.id}`}>
              <form action={P.saveFaq} className="pp-secform">
                <Hid eventId={e.id} tab="public" id={f.id} />
                <div className="pp-l"><label htmlFor={`fq-${f.id}`}>Question</label><input id={`fq-${f.id}`} name="question" defaultValue={f.question} maxLength={240} required /></div>
                <div className="pp-o"><label htmlFor={`fa-${f.id}`}>Answer</label><textarea id={`fa-${f.id}`} name="answer" rows={3} maxLength={2000} defaultValue={f.answer} required /></div>
                <div className="pp-t"><button className="small">Save</button></div>
              </form>
              <div className="pp-seccontrols-wrap">
                <Move action={P.moveFaq} eventId={e.id} id={f.id} first={i === 0} last={i === faqs.length - 1} label="this question" />
                <form action={P.deleteFaq}><Hid eventId={e.id} tab="public" id={f.id} /><button className="danger small ib" title="Remove this question" aria-label="Remove this question" data-confirm="The question and its answer are removed from the public page." data-confirm-label="Remove question" data-confirm-title="Remove this question?">✕</button></form>
              </div>
            </div>
          ))}
        </div>
        {faqs.length < MAX_FAQS ? (
          <form action={P.addFaq} className="pp-add">
            <h3>Add a question</h3>
            <Hid eventId={e.id} tab="public" />
            <div><label htmlFor="faq_q">Question</label><input id="faq_q" name="question" maxLength={240} required placeholder="For example: Is parking available?" /></div>
            <div><label htmlFor="faq_a">Answer</label><textarea id="faq_a" name="answer" rows={3} maxLength={2000} required /></div>
            <div className="pp-t"><button>Add question</button></div>
          </form>
        ) : <p className="muted small">An event can have up to {MAX_FAQS} questions.</p>}
      </section>
    </>
  );
}
