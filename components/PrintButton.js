'use client';
export default function PrintButton() {
  return <button type="button" className="secondary small" style={{ marginTop: 0 }} onClick={() => window.print()}>Print</button>;
}
