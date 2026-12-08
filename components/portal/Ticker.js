'use client';
import { useEffect, useState } from 'react';

// The live countdown in the hero. It starts from the server's clock and then ticks every 20 seconds.
export default function Ticker({ target, now }) {
  const [t, setT] = useState(now);
  useEffect(() => {
    const id = setInterval(() => setT(Date.now()), 20000);
    return () => clearInterval(id);
  }, []);
  const ms = Math.max(0, new Date(target).getTime() - t);
  const days = Math.floor(ms / 86400000);
  const hrs = Math.floor((ms % 86400000) / 3600000);
  const min = Math.floor((ms % 3600000) / 60000);
  const two = (n) => String(n).padStart(2, '0');
  return (
    <div className="pt-cn-row" role="timer" aria-label={`${days} days, ${hrs} hours and ${min} minutes to go`}>
      <div><b>{days}</b><span>days</span></div>
      <div><b>{two(hrs)}</b><span>hrs</span></div>
      <div><b>{two(min)}</b><span>min</span></div>
    </div>
  );
}
