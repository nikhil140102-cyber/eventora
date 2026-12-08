'use client';
import { useEffect } from 'react';

// Shown when a page fails while loading. The rest of the app keeps working; "Try again" re-runs the page.
export default function ErrorPage({ error, reset }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="login-bg">
      <header className="topbar"><a href="/" className="brand"><img src="/logo-mark.svg" width="30" height="30" alt="" className="logo-mark" /><span className="lw">Event</span><span className="lw-x">rix</span></a></header>
      <main className="page">
        <div className="card narrow notice-page">
          <p className="big-code">Oops</p>
          <h1>Something went wrong</h1>
          <p className="muted">That page could not be loaded. Your data is safe. Please try again, and if it keeps happening, tell the team{error?.digest ? <> and quote <code>{error.digest}</code></> : null}.</p>
          <div className="btn-row">
            <button type="button" onClick={() => reset()}>Try again</button>
            <a className="btn secondary" href="/">Go home</a>
          </div>
        </div>
      </main>
    </div>
  );
}
