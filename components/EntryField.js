// One labelled field inside an add / edit pop-up. `wide` makes it span both columns.
export function Fields({ children }) { return <div className="modal-fields">{children}</div>; }
export function Field({ id, label, wide = false, children }) {
  return <div className={`modal-field${wide ? ' wide' : ''}`}><label htmlFor={id}>{label}</label>{children}</div>;
}
