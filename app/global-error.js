'use client';

// Last line of defence: used only if the page frame itself breaks, so it carries its own minimal styling.
export default function GlobalError({ reset }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#f6f3ec', color: '#1c1b2e', display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <div style={{ maxWidth: 420, padding: 24, textAlign: 'center' }}>
          <h1 style={{ fontFamily: 'Georgia, serif' }}>Eventora hit a problem</h1>
          <p style={{ color: '#6b6880' }}>Please try again. If it keeps happening, tell the team.</p>
          <button onClick={() => reset()} style={{ background: '#1c1b2e', color: '#fff', border: 0, borderRadius: 8, padding: '10px 18px', fontWeight: 600, cursor: 'pointer' }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
