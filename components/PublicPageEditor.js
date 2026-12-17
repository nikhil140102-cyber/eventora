import Link from 'next/link';
import { Hid } from '@/components/EventFrame.js';
import RegFields, { AcceptBox } from '@/components/RegFields.js';
import * as P from '@/app/actions/publicpage.js';
import { db } from '@/lib/db.js';
import { eventFeatures } from '@/lib/features.js';
import { BUILTIN, DEFAULT_ACCEPT, DEFAULT_BUTTON, KINDS, SECTION, WIDTHS, builtinOf, ensureFields, kindName, loadFields, loadFormSettings, widthOf } from '@/lib/formfields.js';
import { HERO_SIZE, SAMPLE_HEROES, coverOf, isOwnCover, isSampleCover, kindLabel, paletteFor } from '@/lib/publicpage.js';
import { BODY_MAX, MAX_SECTIONS, TITLE_MAX, ensureSections, loadSections } from '@/lib/sections.js';
import PublicPageContent from '@/components/PublicPageContent.js';
import PpOpen from '@/components/PpOpen.js';
import { AddBox, Block, Item } from '@/components/PpBlock.js';
import { MAX_TAGLINES, TAGLINE_MAX, taglinesOf } from '@/lib/pagecontent.js';
import './publicpage.css';

// The editor for the public page of an event: the hero picture and the registration form (with its preview).
// It is shown on the Details tab, under Details and Agenda, when the "Edit the public page here" switch is on. The caller has already checked the event.setup permission.
export default async function PublicPageEditor({ event: e }) {
  await ensureFields(e.id);
  await ensureSections(db, e.id);
  const [fields, features, formSettings, own, tg] = await Promise.all([
    loadFields(e.id),
    eventFeatures(e.id),
    loadFormSettings(e.id),
    db.one('select width, height, length(data)::int as bytes from event_cover_images where event_id = $1', [e.id]),
    db.one('select taglines from events where id = $1', [e.id]),
  ]);
  const taglines = taglinesOf(tg?.taglines);
  const sections = await loadSections(db, e.id);
  const cover = coverOf(e);
  const palette = paletteFor(e.slug);
  const using = !cover ? 'none' : isOwnCover(cover) ? 'upload' : isSampleCover(cover) ? 'sample' : 'link';
  const live = e.status === 'open';
  const mealsOn = features.has('meals');
  // Standard questions the manager removed: listed so any of them can be brought back.
  const removed = BUILTIN.filter((b) => !b.locked && !fields.some((f) => f.field_key === b.key));
  const questions = fields.filter((f) => f.kind !== SECTION).length;

  return (
    <div className="pp-embed">
      <PpOpen k={Date.now()} />
      <nav className="subtabs" aria-label="Public page sections">
        <a className="subtab" href="#hero">Hero image</a>
        <a className="subtab" href="#taglines">Taglines</a>
        <a className="subtab" href="#sections">Sections</a>
        <a className="subtab" href="#speakers">Speakers</a>
        <a className="subtab" href="#cards">Cards</a>
        <a className="subtab" href="#venue-map">Venue map</a>
        <a className="subtab" href="#faqs">FAQs</a>
        <a className="subtab" href="#form">Registration form</a>
        {live ? <Link className="subtab" href={`/e/${e.slug}`}>View the public page</Link> : null}
      </nav>
      {!live ? <p className="alert info">This event is {e.status === 'closed' ? 'closed' : 'not open for registration yet'}. Guests can only see the public page while its status is <b>Open for registration</b> (change the Status above). You can get everything ready here first.</p> : null}

      <Block id="hero" title="Hero image" note={using === 'none' ? 'Designed cover' : using === 'upload' ? 'Your upload' : using === 'sample' ? 'Sample picture' : 'Web link'}>
        <p className="muted small">The wide picture at the top of the public event page. It is also the banner guests see after they log in. Pick one of our sample pictures, or upload your own.</p>

        <div className="pp-top">
          <div>
            <div className="pp-frame" style={{ '--c1': palette.a, '--c2': palette.b, '--c3': palette.c }}>
              {cover ? <img src={cover} alt="Current hero picture" /> : <span className="pp-art" aria-hidden="true" />}
              <span className="pp-shade" aria-hidden="true" />
              <span className="pp-fake"><i>{kindLabel(e)}</i><b>{e.title}</b></span>
            </div>
            <p className="pp-cap">
              {using === 'none' ? 'No picture yet: Eventora draws a colourful cover.' : using === 'sample' ? `Using the sample “${SAMPLE_HEROES.find((x) => x.url === cover).name}”.` : using === 'upload' ? `Your upload${own ? ` (${own.width} × ${own.height} px, ${(own.bytes / 1048576).toFixed(1)} MB)` : ''}.` : 'Using a picture from a web link.'}
            </p>
          </div>
          <aside className="pp-size" aria-label="Size guide">
            <h3>Size guide</h3>
            <div className="pp-diagram" aria-hidden="true">
              <div className="pp-d-title">Title area</div>
              <div className="pp-d-safe">Keep faces and key details here</div>
              <span className="pp-d-w">{HERO_SIZE.w} px</span><span className="pp-d-h">{HERO_SIZE.h} px</span>
            </div>
            <ul>
              <li><b>{HERO_SIZE.w} × {HERO_SIZE.h} px</b> is the best size (wide, 2.4 : 1).</li>
              <li>At least {HERO_SIZE.minW} × {HERO_SIZE.minH} px.</li>
              <li>JPG, PNG or WebP, up to {HERO_SIZE.maxMB} MB.</li>
              <li>The title sits on the left over a dark shade, and the sides are cropped on phones, so keep the important part in the middle.</li>
            </ul>
          </aside>
        </div>

        <h3 className="pp-h3">Sample pictures</h3>
        <div className="pp-samples">
          {SAMPLE_HEROES.map((s) => {
            const on = cover === s.url;
            return (
              <form key={s.key} action={P.useSampleHero} className={`pp-sample${on ? ' on' : ''}`}>
                <Hid eventId={e.id} tab="public" extra={{ sample: s.key }} />
                <span className="pp-thumb"><img src={s.url} alt={`${s.name} sample`} loading="lazy" />{on ? <em>In use</em> : null}</span>
                <b>{s.name}</b><small>{s.note} · {HERO_SIZE.w} × {HERO_SIZE.h} px</small>
                <button className={on ? 'secondary small' : 'small'} disabled={on}>{on ? 'Using this' : 'Use this picture'}</button>
              </form>
            );
          })}
        </div>

        <h3 className="pp-h3">Upload your own</h3>
        <form action={P.uploadHero} className="pp-upload">
          <Hid eventId={e.id} tab="public" />
          <input type="file" name="file" accept="image/jpeg,image/png,image/webp" required aria-label="Choose a picture" />
          <button>Upload picture</button>
        </form>
        <p className="muted small" style={{ margin: '6px 0 0' }}>Use a picture you have the right to use. It is shown to everyone who opens the event page.</p>

        <div className="pp-more">
          <details>
            <summary>Use a picture from a web link instead</summary>
            <form action={P.setHeroLink} className="pp-upload">
              <Hid eventId={e.id} tab="public" />
              <input name="cover_url" type="url" placeholder="https://example.com/photo.jpg" defaultValue={using === 'link' ? e.cover_url : ''} required />
              <button className="secondary">Save link</button>
            </form>
          </details>
          {cover ? (
            <form action={P.clearHero}><Hid eventId={e.id} tab="public" /><button className="danger small" data-confirm="The public page goes back to Eventora's designed cover." data-confirm-label="Remove picture" data-confirm-title="Remove the hero picture?">Remove the picture</button></form>
          ) : null}
        </div>
      </Block>

      <Block id="taglines" title="Taglines" note={taglines.length ? `${taglines.length} ${taglines.length === 1 ? 'line' : 'lines'}` : 'None yet, so none show'}>
        <p className="muted small">Two or three short lines shown right under the event title at the top of the public page. The “About this event” text on the page comes from the event <b>Description</b> on this tab, so it is not repeated here. Leave all three empty to show no taglines.</p>
        <form action={P.saveTaglines} className="pp-secform">
          <Hid eventId={e.id} tab="public" />
          {Array.from({ length: MAX_TAGLINES }, (_, i) => (
            <div key={i} className="pp-l"><label htmlFor={`tg-${i + 1}`}>Tagline {i + 1}{i > 0 ? <span className="rf-opt"> (optional)</span> : null}</label><input id={`tg-${i + 1}`} name={`tagline_${i + 1}`} defaultValue={taglines[i] ?? ''} maxLength={TAGLINE_MAX} placeholder={i === 0 ? 'For example: Find with Acme. Fix with Beta.' : ''} /></div>
          ))}
          <div className="pp-t"><span className="muted small">The first line is shown larger.</span><button className="small">Save taglines</button></div>
        </form>
      </Block>

      <Block id="sections" title="Description sections" note={`${sections.length} ${sections.length === 1 ? 'section' : 'sections'}`}>
        <p className="muted small">Text blocks on the public page, under the agenda. <b>Session</b> is ready for you: write about the sessions and it appears on the page. Add more sections for anything else guests should read (the venue, who it is for, what to bring). A section with no text is not shown.</p>
        <div className="pp-secs">
          {sections.map((sec, i) => (
            <Item key={sec.id} id={`section-${sec.id}`} head={<b>{sec.title}</b>} sub={String(sec.body).trim() ? 'Shown on the page' : 'Empty, not shown'}>
              <div className="pp-secbox">
                <form action={P.saveSection} className="pp-secform">
                  <Hid eventId={e.id} tab="public" id={sec.id} />
                  <div className="pp-l"><label htmlFor={`st-${sec.id}`}>Section title</label><input id={`st-${sec.id}`} name="title" defaultValue={sec.title} maxLength={TITLE_MAX} required /></div>
                  <div className="pp-o"><label htmlFor={`sb-${sec.id}`}>Description</label><textarea id={`sb-${sec.id}`} name="body" rows={5} maxLength={BODY_MAX} defaultValue={sec.body} placeholder="Write what guests should know. Line breaks are kept." /></div>
                  <div className="pp-t">
                    <span className="muted small">{String(sec.body).trim() ? 'Shown on the public page.' : 'Empty, so not shown yet.'}</span>
                    <button className="small">Save</button>
                  </div>
                </form>
                <div className="pp-seccontrols">
                  <form action={P.moveSection}><Hid eventId={e.id} tab="public" id={sec.id} extra={{ dir: 'up' }} /><button className="secondary small ib" title="Move up" disabled={i === 0} aria-label={`Move ${sec.title} up`}>↑</button></form>
                  <form action={P.moveSection}><Hid eventId={e.id} tab="public" id={sec.id} extra={{ dir: 'down' }} /><button className="secondary small ib" title="Move down" disabled={i === sections.length - 1} aria-label={`Move ${sec.title} down`}>↓</button></form>
                  {sec.kind === 'custom' ? (
                    <form action={P.deleteSection}><Hid eventId={e.id} tab="public" id={sec.id} /><button className="danger small ib" title="Remove this section" aria-label={`Remove ${sec.title}`} data-confirm="The section and its text are removed from the public page." data-confirm-label="Remove section" data-confirm-title={`Remove "${sec.title}"?`}>✕</button></form>
                  ) : null}
                </div>
              </div>
            </Item>
          ))}
        </div>
        {sections.length < MAX_SECTIONS ? (
          <AddBox label="+ Add a section">
            <form action={P.addSection} className="pp-add">
              <Hid eventId={e.id} tab="public" />
              <div className="pp-addgrid">
                <div><label htmlFor="sec_title">Title</label><input id="sec_title" name="title" maxLength={TITLE_MAX} required placeholder="For example: Who should come" /></div>
                <div className="pp-wide"><label htmlFor="sec_body">Description</label><textarea id="sec_body" name="body" rows={4} maxLength={BODY_MAX} /></div>
              </div>
              <div className="pp-t"><button>Add section</button></div>
            </form>
          </AddBox>
        ) : <p className="muted small">An event can have up to {MAX_SECTIONS} sections.</p>}
      </Block>

      <PublicPageContent event={e} />

      <Block id="form" title="Registration form" note={`${questions} ${questions === 1 ? 'question' : 'questions'}`}>
        <p className="muted small">Choose what guests are asked when they register for <b>{e.title}</b>. Start from the standard form or a blank one. Name and email are always asked. Guests are never asked for a password: their login is emailed to them, and you can set or reset it from the Registrations table. Change or remove any other question, add your own, add a section heading to group them, and move things with the arrows. The preview on the right shows what guests will see. The questions you add also become columns on the Registrations, Guests and Hosts tabs.</p>
        {mealsOn ? null : <p className="alert info" style={{ margin: '8px 0' }}>Meals is switched off for this event, so the food questions start hidden. Turn Meals on in Setup to ask for Veg / Non-veg and allergies.</p>}

        <div className="pp-formgrid">
          <div className="pp-fields">
            {fields.map((f, i) => {
              const bi = builtinOf(f.field_key);
              const locked = !!bi?.locked;
              const sec = f.kind === SECTION;
              return (
                <details key={f.id} id={`field-${f.id}`} className={`pp-field pp-fitem${sec ? ' pp-sec' : ''}${f.chosen && !f.meals_off ? '' : ' off'}`}>
                  <summary className="pp-fsum">
                    <span className="pp-num">{i + 1}</span>
                    <b className="pp-flabel">{f.label}</b>
                    <span className="pp-ktag">{sec ? 'Section heading' : kindName(f.kind)}</span>
                    {locked ? <span className="pp-lock">Always asked</span> : f.builtin ? <span className="pp-lock">Standard</span> : null}
                    {!sec && f.required && !locked ? <span className="pp-ktag">Required</span> : null}
                    {f.chosen && !f.meals_off ? null : <span className="pp-ktag">Hidden</span>}
                  </summary>
                  <div className="pp-fhead">
                    <span className="pp-sp" />
                    <form action={P.moveFormField}><Hid eventId={e.id} tab="public" id={f.id} extra={{ dir: 'up' }} /><button className="secondary small ib" title="Move up" disabled={i === 0} aria-label="Move up">↑</button></form>
                    <form action={P.moveFormField}><Hid eventId={e.id} tab="public" id={f.id} extra={{ dir: 'down' }} /><button className="secondary small ib" title="Move down" disabled={i === fields.length - 1} aria-label="Move down">↓</button></form>
                    {!locked ? <form action={P.deleteFormField}><Hid eventId={e.id} tab="public" id={f.id} /><button className="danger small ib" title={sec ? 'Remove this heading' : 'Remove this question'} aria-label={sec ? 'Remove this heading' : 'Remove this question'} data-confirm={sec ? `Remove the heading “${f.label}” from the form?` : f.builtin ? `Remove “${f.label}” from the form? You can bring it back from “Standard questions you removed”. Answers people already gave are kept.` : `Remove “${f.label}” from the form? Answers people already gave are kept.`} data-confirm-label="Remove" data-confirm-title={sec ? 'Remove this heading?' : 'Remove this question?'}>✕</button></form> : null}
                  </div>
                  <form action={P.saveFormField} className="pp-fbody">
                    <Hid eventId={e.id} tab="public" id={f.id} />
                    <div className="pp-l"><label htmlFor={`l-${f.id}`}>{sec ? 'Heading' : 'Question'}</label><input id={`l-${f.id}`} name="label" defaultValue={f.label} maxLength={80} required /></div>
                    {!f.builtin && !sec ? (
                      <div className="pp-k"><label htmlFor={`k-${f.id}`}>Type</label>
                        <select id={`k-${f.id}`} name="kind" defaultValue={f.kind}>{KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
                    ) : null}
                    {!f.builtin && f.kind === 'choice' ? <div className="pp-o"><label htmlFor={`o-${f.id}`}>Choices (one per line)</label><textarea id={`o-${f.id}`} name="options" rows={5} defaultValue={f.options} /></div> : null}
                    {f.builtin && f.kind === 'choice' ? <p className="pp-fixed muted small">Choices: {String(f.options).split('\n').join(' · ')}. The answer is saved on the guest and shown to your team with the meals.</p> : null}
                    {f.meals_off ? <p className="pp-fixed muted small">Not on the form right now: guests are asked about food only while the <b>Meals</b> module is on. Turn it on in Setup and this question comes back.</p> : null}
                    <div className="pp-h"><label htmlFor={`h-${f.id}`}>{sec ? 'Text under the heading (optional)' : 'Small hint under it (optional)'}</label><input id={`h-${f.id}`} name="help" defaultValue={f.help} maxLength={sec ? 300 : 160} /></div>
                    {sec ? null : (
                      <div className="pp-w"><label htmlFor={`w-${f.id}`}>Width on the form</label>
                        <select id={`w-${f.id}`} name="width" defaultValue={String(widthOf(f))}>{WIDTHS.map(([w, n]) => <option key={w} value={w}>{n}</option>)}</select></div>
                    )}
                    <div className="pp-t">
                      {locked ? <span className="muted small">Name and email are required for every registration.</span> : (
                        <>
                          <label className="tog"><input type="checkbox" name="enabled" defaultChecked={f.chosen} /><i /> {sec ? 'Show on the form' : 'Show on the form'}</label>
                          {sec ? null : <label className="tog"><input type="checkbox" name="required" defaultChecked={f.required} /><i /> Required</label>}
                        </>
                      )}
                      <button className="small">Save</button>
                    </div>
                  </form>
                </details>
              );
            })}

            {removed.length ? (
              <div className="pp-restore">
                <h3>Standard questions you removed</h3>
                <p className="muted small">Bring one back and it is added at the end of the form.</p>
                <div className="pp-restore-list">
                  {removed.map((b) => (
                    <form key={b.key} action={P.restoreStandardQuestion}>
                      <Hid eventId={e.id} tab="public" extra={{ key: b.key }} />
                      <button className="secondary small" aria-label={`Bring back ${b.label}`}>+ {b.label}</button>
                    </form>
                  ))}
                </div>
              </div>
            ) : null}

            <AddBox label="+ Add a section heading">
            <form action={P.addFormSection} className="pp-add pp-addsec">
              <h3>Add a section heading</h3>
              <p className="muted small" style={{ margin: '0 0 8px' }}>A title with an optional line of text. It groups the questions under it and is not a question, so nothing is asked.</p>
              <Hid eventId={e.id} tab="public" />
              <div className="pp-addgrid">
                <div><label htmlFor="s_label">Heading</label><input id="s_label" name="label" maxLength={80} required placeholder="For example: Travel and stay" /></div>
                <div><label htmlFor="s_help">Text under the heading (optional)</label><input id="s_help" name="help" maxLength={300} /></div>
              </div>
              <div className="pp-t"><button>Add heading</button></div>
            </form>
            </AddBox>

            <AddBox label="+ Add a question">
            <form action={P.addFormField} className="pp-add">
              <h3>Add a question</h3>
              <Hid eventId={e.id} tab="public" />
              <div className="pp-addgrid">
                <div><label htmlFor="n_label">Question</label><input id="n_label" name="label" maxLength={80} required placeholder="For example: T-shirt size" /></div>
                <div><label htmlFor="n_kind">Type</label><select id="n_kind" name="kind" defaultValue="text">{KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
                <div><label htmlFor="n_width">Width on the form</label><select id="n_width" name="width" defaultValue="100">{WIDTHS.map(([w, n]) => <option key={w} value={w}>{n}</option>)}</select></div>
                <div className="pp-wide"><label htmlFor="n_opts">Choices (only for the drop-down, one per line)</label><textarea id="n_opts" name="options" rows={5} placeholder={'S\nM\nL\nXL'} /></div>
                <div className="pp-wide"><label htmlFor="n_help">Small hint under it (optional)</label><input id="n_help" name="help" maxLength={160} /></div>
              </div>
              <div className="pp-t"><label className="tog"><input type="checkbox" name="required" /><i /> Required</label><button>Add question</button></div>
            </form>
            </AddBox>

            <AddBox label="End of the form: acceptance box and button text" id="form-end">
            <form action={P.saveFormSettings} className="pp-add pp-end">
              <h3>End of the form</h3>
              <p className="muted small" style={{ margin: '0 0 8px' }}>Ask guests to accept something before they register (for example your terms or a code of conduct), and change the words on the button.</p>
              <Hid eventId={e.id} tab="public" />
              <div className="pp-t" style={{ marginTop: 0 }}><label className="tog"><input type="checkbox" name="accept_on" defaultChecked={formSettings.accept_on} /><i /> Ask guests to tick an acceptance box</label></div>
              <div className="pp-addgrid">
                <div className="pp-wide"><label htmlFor="a_text">Text next to the box</label><input id="a_text" name="accept_text" maxLength={300} defaultValue={formSettings.accept_custom ? formSettings.accept_text : ''} placeholder={DEFAULT_ACCEPT} /></div>
                <div className="pp-wide"><label htmlFor="a_url">Link to read more (optional)</label><input id="a_url" name="accept_url" type="url" maxLength={300} defaultValue={formSettings.accept_url} placeholder="https://example.com/terms" /></div>
                <div><label htmlFor="b_text">Button text</label><input id="b_text" name="button_text" maxLength={30} defaultValue={formSettings.button_custom ? formSettings.button_text : ''} placeholder={DEFAULT_BUTTON} /></div>
              </div>
              <div className="pp-t"><span className="muted small">Leave the text boxes empty to use the standard words.</span><button>Save</button></div>
            </form>
            </AddBox>

            <div className="pp-reset">
              <form action={P.resetFormFields}>
                <Hid eventId={e.id} tab="public" />
                <button className="secondary small" data-confirm="This removes your own questions and headings and brings back the standard ones. Answers people already gave are kept." data-confirm-label="Reset the form" data-confirm-title="Go back to the standard form?">Reset to the standard form</button>
              </form>
              <form action={P.startBlankForm}>
                <Hid eventId={e.id} tab="public" />
                <button className="secondary small" data-confirm="Everything is removed from the form except Name and Email, so you can build it from nothing. The standard questions can be brought back one by one. Answers people already gave are kept." data-confirm-label="Start a blank form" data-confirm-title="Start from a blank form?">Start from a blank form</button>
              </form>
              <span className="muted small">{questions} {questions === 1 ? 'question' : 'questions'} on the form</span>
            </div>
          </div>

          <aside className="pp-preview-col" aria-label="Preview of the form">
            <div className="ev-reg pp-prev">
              <p className="pp-prev-k">Preview <span>(try the drop-downs; nothing is sent)</span></p>
              <h2>Reserve your place</h2>
              <RegFields fields={fields} pre="pv_" preview />
              <AcceptBox settings={formSettings} pre="pv_" />
              <button className="ev-submit" type="button" disabled>{formSettings.button_text}</button>
            </div>
          </aside>
        </div>
      </Block>
    </div>
  );
}
