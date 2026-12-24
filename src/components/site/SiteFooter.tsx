"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BRAND, CHAIN, explorerAddress, hasGithub } from "@/config/brand";
import { ESCROW_ADDRESS, escrowLive } from "@/config/contracts";
import { ASSETS } from "@/config/assets";
import { FOOTER } from "@/config/nav";
import { CaPill } from "@/components/site/CaPill";
import { Wordmark } from "@/components/site/Mark";

/*
 * The page slides off a footer that waits underneath. Where that does not fit (small or low windows, no script, reduced motion)
 * the footer is an ordinary block at the end.
 */
export function SiteFooter() {
  const el = useRef<HTMLElement>(null);
  const bg = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState(0);

  useEffect(() => {
    const foot = el.current;
    if (!foot) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let under = false;
    let raf = 0;
    const paint = () => {
      raf = 0;
      const r = foot.getBoundingClientRect();
      const left = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
      const seen = Math.min(1, Math.max(0, under ? 1 - left / Math.max(1, r.height) : (window.innerHeight - r.top) / Math.max(1, r.height)));
      if (bg.current) bg.current.style.transform = calm.matches || under ? "" : `translateY(${(1 - seen) * 100}px)`;
      if (box.current) box.current.style.transform = calm.matches ? "" : `translateY(${(1 - seen) * (under ? 400 : 120)}px)`;
    };
    const ask = () => (raf ||= requestAnimationFrame(paint));
    const measure = () => {
      const h = (box.current?.offsetHeight ?? 0) + 400;
      under = window.innerWidth > 720 && h <= window.innerHeight + 260 && !calm.matches;
      setSpace(under ? h : 0);
      ask();
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", ask, { passive: true });
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", ask);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <>
      <div style={{ height: space }} aria-hidden="true" />
      <footer ref={el} onFocusCapture={() => space > 0 && window.scrollTo(0, document.documentElement.scrollHeight)} className={`pg-footer ${space ? "under" : ""}`}>
        <div ref={bg} className="absolute inset-0">
          <img src={ASSETS.footer} alt="" className="pg-footer-bg" loading="lazy" />
          <div className="pg-footer-tint" />
        </div>
        <div ref={box} className="pg-footer-box">
          <div>
            <Wordmark size={32} />
            <p className="max-w-[320px]">Prepaid credits for paid services on {CHAIN.name}. The payment is public. A credit does not say which payment it came from.</p>
            <CaPill testid="footer-ca" />
            <p className="text-[14px] text-ondark2">
              Escrow:{" "}
              {escrowLive() ? (
                <a href={explorerAddress(ESCROW_ADDRESS)} target="_blank" rel="noreferrer" className="pg-hash">
                  {ESCROW_ADDRESS}
                </a>
              ) : (
                "not deployed yet"
              )}
            </p>
            {BRAND.hasX || hasGithub ? (
              <p className="flex gap-4">
                {BRAND.hasX ? <a href={BRAND.x} target="_blank" rel="noreferrer">X</a> : null}
                {hasGithub ? <a href={BRAND.github} target="_blank" rel="noreferrer">GitHub</a> : null}
              </p>
            ) : null}
          </div>
          {FOOTER.map((g) => (
            <div key={g.label}>
              <strong>{g.label}</strong>
              {g.items.map((i) =>
                i.href.startsWith("/api") || i.href.endsWith(".txt") ? (
                  <a key={i.href} href={i.href}>{i.label}</a>
                ) : (
                  <Link key={i.href} href={i.href}>{i.label}</Link>
                ),
              )}
            </div>
          ))}
        </div>
      </footer>
    </>
  );
}
