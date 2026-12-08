'use client';

import { useLayoutEffect, useState } from 'react';

// A whole number that counts up from zero when it appears. Anything else (text, a dash, an amount with units) is shown as it is.
// The server sends the real number, so the page is right without JavaScript; people who prefer reduced motion see no counting.
export default function CountUp({ value, ms = 900 }) {
  const isNum = typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0 && value < 1e7;
  const [shown, setShown] = useState(value);
  useLayoutEffect(() => {
    if (!isNum || (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) || value === 0) return undefined;
    let raf; const t0 = performance.now();
    setShown(0);
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, isNum, ms]);
  return <>{isNum ? shown : value}</>;
}
