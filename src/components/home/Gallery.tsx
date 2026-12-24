"use client";

import { useRef } from "react";
import { ArrowLeft, ArrowRight } from "@/components/site/Icons";

/** Heading, arrow buttons and a sideways row of cards. */
export function Gallery({ eyebrow, title, action, className, children }: { eyebrow: string; title: string; action?: React.ReactNode; className: string; children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const move = (dir: number) => {
    const el = row.current;
    if (!el) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * Math.min(el.clientWidth * 0.86, 760), behavior: calm ? "auto" : "smooth" });
  };
  return (
    <>
      <div className="pg-galleryhead" data-reveal>
        <div>
          <p className="pg-eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
        <div>
          <button type="button" className="pg-arrow" aria-label={`Previous: ${eyebrow}`} onClick={() => move(-1)}><ArrowLeft size={18} /></button>
          <button type="button" className="pg-arrow" aria-label={`Next: ${eyebrow}`} onClick={() => move(1)}><ArrowRight size={18} /></button>
          {action}
        </div>
      </div>
      <div ref={row} className={`pg-gallery ${className}`} data-stagger tabIndex={0} role="group" aria-label={title}>
        {children}
      </div>
    </>
  );
}
