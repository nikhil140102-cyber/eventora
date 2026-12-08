import Link from 'next/link';
import Shell from '@/components/Shell.js';

export default function Forbidden() {
  return (
    <Shell>
      <div className="card narrow">
        <h1>Not allowed</h1>
        <p className="muted">Your account does not have access to that page.</p>
        <Link className="btn" href="/">Go home</Link>
      </div>
    </Shell>
  );
}
