import { Hid } from '@/components/EventFrame.js';
import { AddBox, Block, Item } from '@/components/PpBlock.js';
import * as P from '@/app/actions/publicpage.js';
import { db } from '@/lib/db.js';
import { venuesOf } from '@/lib/venues.js';
import { MAX_CARD_ROWS, MAX_FAQS, MAX_SPEAKERS, SPEAKER_LINKS, cardRows, initials, loadCards, loadFaqs, loadSpeakers } from '@/lib/pagecontent.js';

// Speakers, cards, the venue map link and questions for the public page, edited under Details > Public page. A block with nothing in it is not shown on the page.
// Each block folds away (and so does each speaker and question) so the editor stays short.
function Move({ action, eventId, id, extra = {}, first, last, label }) {
  return (
    <div className="pp-seccontrols">
      <form action={action}><Hid eventId={eventId} tab="public" id={id} extra={{ ...extra, dir: 'up' }} /><button className="secondary small ib" title="Move up" disabled={first} aria-label={`Move ${label} up`}>↑</button></form>
      <form action={action}><Hid eventId={eventId} tab="public" id={id} extra={{ ...extra, dir: 'down' }} /><button className="secondary small ib" title="Move down" disabled={last} aria-label={`Move ${label} down`}>↓</button></form>
    </div>
  );
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The switch for a picture and, only while it is on, the upload box. The switch comes first, at the top of the card it belongs to.
function PicOption({ id, switchName, fileName, label, fileLabel, has, on }) {
  return (
    <div className="pp-imgopt">
      <label className="tog"><input type="checkbox" name={switchName} defaultChecked={on} /><i /> {label}</label>
      <div className="pp-file pp-ifon"><label htmlFor={id}>{has ? `Replace ${fileLabel}` : fileLabel}</label><input id={id} type="file" name={fileName} accept="image/jpeg,image/png,image/webp" /></div>
    </div>
  );
}

function LinkFields({ prefix, sp }) {
  return (
    <div className="pp-links">
      {SPEAKER_LINKS.map((l) => (
        <div key={l.field}><label htmlFor={`${prefix}-${l.field}`}>{l.label} <span className="rf-opt">(optional)</span></label><input id={`${prefix}-${l.field}`} name={l.field} defaultValue={sp?.[l.key] ?? ''} maxLength={300} placeholder={l.hint} /></div>
      ))}
    </div>
  );
}

export default async function PublicPageContent({ event: e }) {
  const [speakers, cards, faqs, head, venues] = await Promise.all([
    loadSpeakers(db, e.id), loadCards(db, e.id), loadFaqs(db, e.id),
    db.one('select cards_heading, map_url from events where id = $1', [e.id]),
    venuesOf(db, e),
  ]);
  const rows = cardRows(cards);
  const canAddRow = rows.length < MAX_CARD_ROWS;

  return (
    <>
      <Block id="speakers" title="Speakers" note={speakers.length ? count(speakers.length, 'speaker', 'speakers') : 'None yet, so the block is hidden'}>
        <p className="muted small">People who speak or host. The block appears on the public page once you add someone. Each speaker has a <b>Show photo</b> switch at the top of their card: on shows the uploaded photo, off shows a simple badge with their initials. Links are optional and show as small icons.</p>
        <div className="pp-secs">
          {speakers.map((sp, i) => (
            <Item key={sp.id} id={`speaker-${sp.id}`}
              head={<><span className="pp-spkpic pp-sm" aria-hidden="true">{sp.show_image && sp.has_image ? <img src={`/e/${e.slug}/speaker/${sp.id}?v=${new Date(sp.image_at).getTime()}`} alt="" /> : initials(sp.name)}</span><b>{sp.name}</b></>}
              sub={sp.role}>
              <div className="pp-secbox">
                <form action={P.saveSpeaker} className="pp-secform">
                  <Hid eventId={e.id} tab="public" id={sp.id} />
                  <PicOption id={`sf-${sp.id}`} switchName="show_image" fileName="file" label="Show photo" fileLabel="photo" has={sp.has_image} on={sp.show_image} />
                  <div className="pp-spk">
                    <span className="pp-spkpic" aria-hidden="true">{sp.show_image && sp.has_image ? <img src={`/e/${e.slug}/speaker/${sp.id}?v=${new Date(sp.image_at).getTime()}`} alt="" /> : initials(sp.name)}</span>
                    <div className="pp-spkfields">
                      <div className="pp-l"><label htmlFor={`sn-${sp.id}`}>Name</label><input id={`sn-${sp.id}`} name="name" defaultValue={sp.name} maxLength={120} required /></div>
                      <div className="pp-l"><label htmlFor={`sr-${sp.id}`}>Role or company</label><input id={`sr-${sp.id}`} name="role" defaultValue={sp.role} maxLength={160} placeholder="For example: Head of Design, Acme" /></div>
                    </div>
                  </div>
                  <div className="pp-o"><label htmlFor={`sbio-${sp.id}`}>About the speaker</label><textarea id={`sbio-${sp.id}`} name="bio" rows={3} maxLength={1200} defaultValue={sp.bio} /></div>
                  <LinkFields prefix={`sl-${sp.id}`} sp={sp} />
                  <div className="pp-t"><button className="small">Save</button></div>
                </form>
                <div className="pp-seccontrols-wrap">
                  <Move action={P.moveSpeaker} eventId={e.id} id={sp.id} first={i === 0} last={i === speakers.length - 1} label={sp.name} />
                  <form action={P.deleteSpeaker}><Hid eventId={e.id} tab="public" id={sp.id} /><button className="danger small ib" title="Remove this speaker" aria-label={`Remove ${sp.name}`} data-confirm="The speaker and their photo are removed from the public page." data-confirm-label="Remove speaker" data-confirm-title={`Remove ${sp.name}?`}>✕</button></form>
                </div>
              </div>
            </Item>
          ))}
        </div>
        {speakers.length < MAX_SPEAKERS ? (
          <AddBox label="+ Add a speaker">
            <form action={P.addSpeaker} className="pp-add">
              <Hid eventId={e.id} tab="public" />
              <PicOption id="spk_file" switchName="show_image" fileName="file" label="Show photo" fileLabel="photo (JPG, PNG or WebP, up to 2 MB)" has={false} on={false} />
              <div className="pp-addgrid">
                <div><label htmlFor="spk_name">Name</label><input id="spk_name" name="name" maxLength={120} required /></div>
                <div><label htmlFor="spk_role">Role or company</label><input id="spk_role" name="role" maxLength={160} /></div>
                <div className="pp-wide"><label htmlFor="spk_bio">About the speaker</label><textarea id="spk_bio" name="bio" rows={3} maxLength={1200} /></div>
              </div>
              <LinkFields prefix="spk" />
              <div className="pp-t"><button>Add speaker</button></div>
            </form>
          </AddBox>
        ) : <p className="muted small">An event can have up to {MAX_SPEAKERS} speakers.</p>}
      </Block>

      <Block id="cards" title="Cards" note={rows.length ? count(rows.length * 2, 'card', 'cards') : 'None yet, so the block is hidden'}>
        <p className="muted small">Short highlight cards, <b>two to a row</b>, so there is always an even number. Each card can have a picture above its title. You add, move and remove them a row at a time. Nothing shows on the public page until you add a row.</p>
        <form action={P.saveCardsHeading} className="pp-inline">
          <Hid eventId={e.id} tab="public" />
          <div><label htmlFor="cards_heading">Heading above the cards <span className="rf-opt">(optional)</span></label><input id="cards_heading" name="cards_heading" defaultValue={head?.cards_heading ?? ''} maxLength={80} placeholder="For example: What we will cover" /></div>
          <button className="secondary small">Save heading</button>
        </form>
        <div className="pp-secs">
          {rows.map(([a, b], i) => (
            <div key={a.id} className="pp-secbox" id={`cards-${a.id}`}>
              <form action={P.saveCardRow} className="pp-secform">
                <Hid eventId={e.id} tab="public" extra={{ id_a: a.id, id_b: b.id }} />
                <div className="pp-pair">
                  {[['a', a], ['b', b]].map(([k, c]) => (
                    <div key={k} className="pp-half">
                      <PicOption id={`cf-${c.id}`} switchName={`show_image_${k}`} fileName={`file_${k}`} label="Picture above the title" fileLabel="picture" has={c.has_image} on={c.show_image} />
                      <div className="pp-l"><label htmlFor={`ct-${c.id}`}>Card title</label><input id={`ct-${c.id}`} name={`title_${k}`} defaultValue={c.title} maxLength={100} required /></div>
                      <div className="pp-o"><label htmlFor={`cb-${c.id}`}>Text</label><textarea id={`cb-${c.id}`} name={`body_${k}`} rows={3} maxLength={600} defaultValue={c.body} /></div>
                    </div>
                  ))}
                </div>
                <div className="pp-t">
                  <div className="pp-rowbtns">
                    {i === rows.length - 1 && canAddRow ? <button type="button" className="secondary small" data-reveal="add-cards" aria-expanded="false" aria-controls="add-cards">+ Add row</button> : null}
                    <button className="small">Save row</button>
                  </div>
                </div>
              </form>
              <div className="pp-seccontrols-wrap">
                <Move action={P.moveCardRow} eventId={e.id} extra={{ id_a: a.id, id_b: b.id }} first={i === 0} last={i === rows.length - 1} label="this row of cards" />
                <form action={P.deleteCardRow}><Hid eventId={e.id} tab="public" extra={{ id_a: a.id, id_b: b.id }} /><button className="danger small ib" title="Remove this row of two cards" aria-label="Remove this row of cards" data-confirm="Both cards in this row are removed from the public page." data-confirm-label="Remove row" data-confirm-title="Remove this row of cards?">✕</button></form>
              </div>
            </div>
          ))}
        </div>
        {canAddRow ? (
          <>
            {rows.length === 0 ? <div className="pp-toolbar"><button type="button" className="small" data-reveal="add-cards" aria-expanded="false" aria-controls="add-cards">+ Add row</button></div> : null}
            <details className="pp-addbox pp-nosum" id="add-cards">
              <summary>Add a row of two cards</summary>
              <form action={P.addCardRow} className="pp-add">
                <h3>New row of two cards</h3>
                <Hid eventId={e.id} tab="public" />
                <div className="pp-pair">
                  {['a', 'b'].map((k) => (
                    <div key={k} className="pp-half">
                      <PicOption id={`card_file_${k}`} switchName={`show_image_${k}`} fileName={`file_${k}`} label="Picture above the title" fileLabel="picture (JPG, PNG or WebP, up to 2 MB)" has={false} on={false} />
                      <div><label htmlFor={`card_title_${k}`}>Card {k === 'a' ? 'one' : 'two'} title</label><input id={`card_title_${k}`} name={`title_${k}`} maxLength={100} required /></div>
                      <div><label htmlFor={`card_body_${k}`}>Text</label><textarea id={`card_body_${k}`} name={`body_${k}`} rows={3} maxLength={600} /></div>
                    </div>
                  ))}
                </div>
                <div className="pp-t"><button>Add row</button></div>
              </form>
            </details>
          </>
        ) : <p className="muted small">The page shows up to {MAX_CARD_ROWS} rows of cards.</p>}
      </Block>

      <Block id="venue-map" title="Venue map link" note={head?.map_url ? 'Your Google Maps link is used' : 'Automatic Google Maps search'}>
        <p className="muted small">The “View on map” and “Open in Maps” buttons open a Google Maps search for the venue name{venues.length === 1 ? <> (<b>{venues[0]}</b>)</> : ''}. To send guests to the exact pin instead, open the place in Google Maps, press <b>Share</b>, copy the link and paste it here. It is used when the event has one venue.</p>
        {venues.length > 1 ? <p className="alert info" style={{ margin: '6px 0' }}>This event has several venues, so each one keeps its own automatic Google Maps button.</p> : null}
        <form action={P.saveMapLink} className="pp-inline">
          <Hid eventId={e.id} tab="public" />
          <div><label htmlFor="map_url">Google Maps link <span className="rf-opt">(optional)</span></label><input id="map_url" name="map_url" type="url" defaultValue={head?.map_url ?? ''} maxLength={600} placeholder="https://maps.app.goo.gl/…" /></div>
          <button className="small">Save link</button>
        </form>
        {head?.map_url ? <p className="muted small" style={{ margin: '8px 0 0' }}><a href={head.map_url} target="_blank" rel="noopener noreferrer">Open the saved link</a> to check it. Clear the box and save to go back to the automatic search.</p> : null}
      </Block>

      <Block id="faqs" title="Questions and answers (FAQs)" note={faqs.length ? count(faqs.length, 'question', 'questions') : 'None yet, so the block is hidden'}>
        <p className="muted small">Common questions guests ask. They appear on the public page, just above “Need help?”, as a list that opens on a click, once you add the first one.</p>
        <div className="pp-secs">
          {faqs.map((f, i) => (
            <Item key={f.id} id={`faq-${f.id}`} head={<b>{f.question}</b>}>
              <div className="pp-secbox">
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
            </Item>
          ))}
        </div>
        {faqs.length < MAX_FAQS ? (
          <AddBox label="+ Add a question">
            <form action={P.addFaq} className="pp-add">
              <Hid eventId={e.id} tab="public" />
              <div><label htmlFor="faq_q">Question</label><input id="faq_q" name="question" maxLength={240} required placeholder="For example: Is parking available?" /></div>
              <div><label htmlFor="faq_a">Answer</label><textarea id="faq_a" name="answer" rows={3} maxLength={2000} required /></div>
              <div className="pp-t"><button>Add question</button></div>
            </form>
          </AddBox>
        ) : <p className="muted small">An event can have up to {MAX_FAQS} questions.</p>}
      </Block>
    </>
  );
}
