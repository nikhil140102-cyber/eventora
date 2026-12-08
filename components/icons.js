// Small inline icons (stroke = currentColor) used to keep the plan rows compact. Safe in server and client components.
const base = { width: 16, height: 16, viewBox: '0 0 18 18', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };

export const Calendar = (p) => <svg {...base} {...p}><rect x="2.5" y="3.5" width="13" height="12" rx="2" /><path d="M2.5 7.5h13M6 2v3M12 2v3" /></svg>;
export const Person = (p) => <svg {...base} {...p}><circle cx="9" cy="6.3" r="2.8" /><path d="M3.5 15.5c.5-3 2.7-4.6 5.5-4.6s5 1.6 5.5 4.6" /></svg>;
export const Link = (p) => <svg {...base} {...p}><path d="M7.5 10.5a3 3 0 0 0 4.2 0l2.3-2.3a3 3 0 0 0-4.2-4.2l-.8.8" /><path d="M10.5 7.5a3 3 0 0 0-4.2 0L4 9.8a3 3 0 0 0 4.2 4.2l.8-.8" /></svg>;
export const Save = (p) => <svg {...base} {...p}><path d="M3 3.5A.5.5 0 0 1 3.5 3h9.2L15 5.3v9.2a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5z" /><path d="M5.5 3v3.5h5V3M5.5 15v-4.5h7V15" /></svg>;
export const Pencil = (p) => <svg {...base} {...p}><path d="M3 15l.8-3.4L12.4 3a1.4 1.4 0 0 1 2 0l.6.6a1.4 1.4 0 0 1 0 2L6.4 14.2zM11 4.5l2.5 2.5" /></svg>;
export const Trash = (p) => <svg {...base} {...p}><path d="M3.5 5h11M7 5V3.5h4V5M5 5l.6 9.5h6.8L13 5M7.5 8v4M10.5 8v4" /></svg>;
export const Plus = (p) => <svg {...base} strokeWidth={2} {...p}><path d="M9 3.5v11M3.5 9h11" /></svg>;
export const Flag = (p) => <svg {...base} {...p}><path d="M4.5 15.5V3M4.5 3.8h8l-1.6 2.7 1.6 2.7h-8" /></svg>;
export const Check = (p) => <svg {...base} strokeWidth={2} {...p}><path d="M4 9.5l3.2 3.2L14 5.8" /></svg>;

// Status as a small progress ring: empty = pending, a quarter, half, three quarters, a tick when done, a dashed ring when not required.
export function StatusIcon({ value, size = 18 }) {
  const frac = { pending: 0, initiated: 0.25, in_progress: 0.5, almost_done: 0.75 }[value];
  const r = 3.6, c = 2 * Math.PI * r;
  if (value === 'done') return <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="currentColor" /><path d="M5.2 9.4l2.5 2.5 5-5.2" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  if (value === 'not_required') return <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="9" cy="9" r="7.2" strokeDasharray="2.4 2.4" /><path d="M5.5 12.5l7-7" strokeLinecap="round" /></svg>;
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="7.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      {frac ? <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeWidth={r * 2} strokeDasharray={`${frac * c} ${c}`} transform="rotate(-90 9 9)" /> : null}
    </svg>
  );
}

// One symbol per event feature (used on the Setup toggle cards).
const FEATURE_PATHS = {
  itinerary: <><circle cx="9" cy="9" r="6.3" /><path d="M9 5.2V9l2.6 1.6" /></>,
  travel: <path d="M15.5 3 2.5 8l4.6 2 2 4.6zM7.1 10 15.5 3" />,
  hotel_flight: <><path d="M2.5 14.5V5M2.5 11h13v3.5M2.5 8.5h6.5a2.5 2.5 0 0 1 2.5 2.5" /><circle cx="5.3" cy="7" r="1.1" /></>,
  flight: <path d="M15.5 3 2.5 8l4.6 2 2 4.6zM7.1 10 15.5 3" />,
  hotel: <><path d="M2.5 14.5V5M2.5 11h13v3.5M2.5 8.5h6.5a2.5 2.5 0 0 1 2.5 2.5" /><circle cx="5.3" cy="7" r="1.1" /></>,
  cab: <><path d="M3 11.5l1.4-4.2A1.5 1.5 0 0 1 5.8 6.3h6.4a1.5 1.5 0 0 1 1.4 1l1.4 4.2v2.3H3z" /><circle cx="5.8" cy="13.6" r="1.1" /><circle cx="12.2" cy="13.6" r="1.1" /><path d="M7.5 4h3" /></>,
  budget: <><rect x="2.5" y="4" width="13" height="10" rx="2" /><circle cx="9" cy="9" r="2.2" /><path d="M5 6.8v.01M13 11.2v.01" /></>,
  checklist: <><path d="M3 4.5l1.3 1.3L6.6 3.5M3 9.5l1.3 1.3L6.6 8.5M3 14.5l1.3 1.3 2.3-2.3" /><path d="M9.5 5h5.5M9.5 10h5.5M9.5 15h5.5" /></>,
  guest_list: <><circle cx="6.5" cy="6.5" r="2.4" /><path d="M2 14.5c.4-2.4 2.1-3.7 4.5-3.7s4.1 1.3 4.5 3.7" /><circle cx="12.6" cy="7.2" r="2" /><path d="M12.4 11c2 0 3.3 1.1 3.6 3" /></>,
  documents: <><path d="M4.5 2.5h6l3 3v10h-9z" /><path d="M10.5 2.5v3h3M6.5 9h5M6.5 12h5" /></>,
  support: <><path d="M3.5 10V9a5.5 5.5 0 0 1 11 0v1" /><rect x="2.5" y="9.5" width="3" height="4.5" rx="1.2" /><rect x="12.5" y="9.5" width="3" height="4.5" rx="1.2" /><path d="M14 14c0 1.5-1.5 2-3.5 2" /></>,
  feedback: <path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5v6a1.5 1.5 0 0 1-1.5 1.5H8l-3.5 3v-3A1.5 1.5 0 0 1 3 10.5z" />,
  polls: <path d="M3.5 15V9.5M7.5 15V4M11.5 15V7.5M15 15H2.5" />,
  wall: <><rect x="2.5" y="3" width="13" height="12" rx="2" /><circle cx="6.7" cy="7.2" r="1.3" /><path d="M2.8 13l4-3.5 3 2.5 2-1.8 3.4 3" /></>,
  landing: <><rect x="2.5" y="3" width="13" height="12" rx="2" /><path d="M2.5 6.5h13M5 4.8v.01M7 4.8v.01M5.5 10h7M5.5 12.5h4" /></>,
  meals: <><path d="M5 2.5v5.2M3 2.5v3.3a2 2 0 0 0 4 0V2.5M5 7.7v7.8" /><path d="M12.5 15.5V2.5c-1.9 1.2-3 3.4-3 5.8v1.7h3" /></>,
  stalls: <><path d="M2.5 7l1.2-3.5h10.6L15.5 7z" /><path d="M2.5 7a2.2 2.2 0 0 0 4.4 0 2.2 2.2 0 0 0 4.2 0 2.2 2.2 0 0 0 4.4 0M3.8 9.5v6h10.4v-6M7.5 15.5v-3.2h3v3.2" /></>,
  media: <><rect x="2.5" y="4.5" width="13" height="10" rx="2" /><circle cx="9" cy="9.5" r="2.6" /><path d="M6 4.5l.8-1.4h4.4l.8 1.4" /></>,
  approval: <><path d="M9 2.5l5.5 2v4.3c0 3.4-2.3 5.7-5.5 6.7-3.2-1-5.5-3.3-5.5-6.7V4.5z" /><path d="M6.4 9.2l1.9 1.9 3.4-3.6" /></>,
};
export const FeatureIcon = ({ name, ...p }) => <svg {...base} width={22} height={22} {...p}>{FEATURE_PATHS[name] || FEATURE_PATHS.itinerary}</svg>;

export const Close = (p) => <svg {...base} strokeWidth={2} {...p}><path d="M4.5 4.5l9 9M13.5 4.5l-9 9" /></svg>;
export const Mail = (p) => <svg {...base} {...p}><rect x="2.5" y="4" width="13" height="10" rx="2" /><path d="M3 5.5l6 4.5 6-4.5" /></svg>;
