'use client';
import { useState } from 'react';
import { Calendar, Flag, Person, StatusIcon } from '@/components/icons.js';

// Compact controls for the plan rows: a symbol on screen, the real <select>/<input> invisibly on top so it still posts with the form.

// Status (progress ring) or stage priority (flag + number). options = [[value, label], ...]
export function IconSelect({ kind, form, name, defaultValue, options, label }) {
  const [v, setV] = useState(String(defaultValue ?? ''));
  const text = (options.find(([k]) => String(k) === v) || [])[1] || '';
  return (
    <span className={`pick ${kind === 'status' ? `st-${v}` : 'prio'}`} title={`${label}: ${text}`}>
      {kind === 'status' ? <StatusIcon value={v} /> : <><Flag /><b>{v}</b></>}
      <select form={form} name={name} value={v} onChange={(e) => setV(e.target.value)} aria-label={label}>
        {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </span>
  );
}

const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

// Who it is assigned to: their initials, or a person outline when unassigned.
export function PersonSelect({ form, name, defaultValue, people }) {
  const [v, setV] = useState(defaultValue || '');
  const who = people.find((p) => p.id === v);
  return (
    <span className={`pick who${who ? ' on' : ''}`} title={who ? `Assigned to ${who.name}` : 'Unassigned'}>
      {who ? <b className="avatar">{initials(who.name)}</b> : <Person />}
      <select form={form} name={name} value={v} onChange={(e) => setV(e.target.value)} aria-label="Assigned to">
        <option value="">Unassigned</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </span>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (v) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? `${Number(v.slice(8, 10))} ${MONTHS[Number(v.slice(5, 7)) - 1]}${v.length >= 16 ? '' : ''}` : '');
const full = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}/.test(v)) return '';
  const d = `${Number(v.slice(8, 10))} ${MONTHS[Number(v.slice(5, 7)) - 1]} ${v.slice(0, 4)}`;
  if (v.length < 16) return d;
  const h = Number(v.slice(11, 13));
  return `${d}, ${((h + 11) % 12) + 1}:${v.slice(14, 16)} ${h < 12 ? 'am' : 'pm'}`;
};

// A compact date box: just a short label ("Due date") or the chosen date, plus a calendar icon. The real date input sits invisibly on
// top, so it still posts with its form and the browser's own picker opens when it is pressed. Works for date and datetime-local.
export function DateField({ form, name, defaultValue = '', type = 'date', text = 'Date', label, late = false, disabled = false, className = '' }) {
  const [v, setV] = useState(defaultValue || '');
  const shown = type === 'date' ? short(v) : full(v).replace(/ \d{4},/, ',');
  const open = (e) => { try { if (!e.currentTarget.disabled && e.currentTarget.showPicker) e.currentTarget.showPicker(); } catch (_) { /* the browser keeps its own picker */ } };
  return (
    <span className={`df${v ? ' on' : ''}${late ? ' late' : ''}${disabled ? ' off' : ''} ${className}`} title={v ? `${label || text}: ${full(v)}${late ? ' (overdue)' : ''}` : `${label || text}: not set`}>
      <span className="df-text">{shown || text}</span>
      <Calendar />
      <input className="df-input" form={form} name={name} type={type} value={v} disabled={disabled} onChange={(e) => setV(e.target.value)} onClick={open} aria-label={label || text} />
    </span>
  );
}

export function DateSelect({ form, name, defaultValue, label = 'Due date', late = false, text = 'Due date' }) {
  return <DateField form={form} name={name} defaultValue={defaultValue} text={text} label={label} late={late} className="df-plan" />;
}
