// Pieces of the Public page editor that fold away, so the page stays short. A block is a card whose heading is always visible and whose body opens on a click;
// the block (and item) a link or redirect points at opens itself (see PpOpen).
export function Block({ id, title, note, children }) {
  return (
    <details className="card pp-card pp-block" id={id}>
      <summary><h2>{title}</h2>{note ? <span className="pp-sum">{note}</span> : null}</summary>
      <div className="pp-bbody">{children}</div>
    </details>
  );
}

// One entry of a list (a speaker, a question, a section): a single line until it is opened.
export function Item({ id, head, sub, children }) {
  return (
    <details className="pp-item" id={id}>
      <summary><span className="pp-ihead">{head}</span>{sub ? <span className="pp-isub">{sub}</span> : null}</summary>
      <div className="pp-ibody">{children}</div>
    </details>
  );
}

// A form kept out of sight until its button is pressed.
export function AddBox({ label, children, id }) {
  return (
    <details className="pp-addbox" id={id}>
      <summary className="pp-addsum">{label}</summary>
      {children}
    </details>
  );
}
