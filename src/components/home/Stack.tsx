"use client";

import { useEffect, useRef, useState } from "react";

export type StackItem = { title: string; text: string; icon: React.ReactNode; panel: React.ReactNode };

/* Three cards and one panel. The open card moves on every 4 s while the section is on screen, until someone picks a card. */
export function Stack({ items }: { items: StackItem[] }) {
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(false);
  const picked = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(([e]) => setAuto(e.isIntersecting && !picked.current), { threshold: 0.3 });
    io.observe(root.current);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => setAt((n) => (n + 1) % items.length), 4000);
    return () => clearTimeout(t);
  }, [auto, at, items.length]);
  return (
    <div ref={root} className="pg-stack pg-gap">
      <div className="grid grid-cols-1 gap-4">
        {items.map((it, i) => (
          <button
            key={it.title}
            type="button"
            className="pg-stackcard pg-corner"
            aria-expanded={at === i}
            onClick={() => {
              picked.current = true;
              setAuto(false);
              setAt(i);
            }}
          >
            <span className="top"><i>{it.icon}</i>{it.title}</span>
            {at === i ? <span className="text">{it.text}</span> : null}
            {at === i && auto ? <span className="pg-progress"><i /></span> : null}
          </button>
        ))}
      </div>
      <div className="pg-stackpanel">
        {items.map((it, i) => (
          <div key={it.title} className={at === i ? "on" : ""} aria-hidden={at !== i}>{it.panel}</div>
        ))}
      </div>
    </div>
  );
}
