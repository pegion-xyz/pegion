"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { BRAND } from "@/config/brand";
import { NAV, NAV_LINK } from "@/config/nav";
import { NavWallet } from "@/components/wallet/WalletButton";
import { ArrowRight, ChevronDown, CloseIcon, MenuIcon } from "@/components/site/Icons";
import { Wordmark } from "@/components/site/Mark";
import { useFocusTrap } from "@/components/site/useFocusTrap";

export function SiteHeader() {
  const path = usePathname();
  const [open, setOpen] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const [part, setPart] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setMobile(false), []);
  useFocusTrap(panel, mobile, close);

  return (
    <header className="pg-header">
      <Link href="/" aria-label={`${BRAND.name} home`} className="text-iris" onClick={close}>
        <Wordmark size={32} />
      </Link>
      <nav className="pg-nav" aria-label="Main">
        {NAV.map((g) => (
          <div
            key={g.label}
            className={`pg-navgroup ${open === g.label ? "open" : ""} ${dismissed === g.label ? "dismissed" : ""}`}
            onMouseLeave={() => {
              setOpen(null);
              setDismissed(null);
            }}
            onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(null)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setOpen(null);
                setDismissed(g.label);
              }
            }}
          >
            <button type="button" className="pg-navbtn" aria-expanded={open === g.label} onClick={() => setOpen(open === g.label ? null : g.label)}>
              {g.label} <ChevronDown size={14} />
            </button>
            <div className="pg-navmenu">
              {g.items.map((i) => (
                <Link
                  key={i.href}
                  href={i.href}
                  aria-current={path === i.href ? "page" : undefined}
                  onClick={() => {
                    setOpen(null);
                    setDismissed(g.label);
                  }}
                >
                  {i.label}
                </Link>
              ))}
            </div>
          </div>
        ))}
        <Link href={NAV_LINK.href} className="pg-navbtn" aria-current={path === NAV_LINK.href ? "page" : undefined}>
          {NAV_LINK.label}
        </Link>
      </nav>
      <div className="flex items-center gap-2.5">
        <NavWallet label="Connect" />
        <button type="button" className="pg-burger" aria-label={mobile ? "Close menu" : "Open menu"} aria-expanded={mobile} onClick={() => setMobile((v) => !v)} data-testid="menu-open">
          {mobile ? <CloseIcon size={18} /> : <MenuIcon size={18} />}
        </button>
      </div>
      {mobile ? (
        <div ref={panel} className="pg-mobile" data-testid="mobile-menu">
          <div className="side">
            {NAV.map((g, i) => (
              <button key={g.label} type="button" className={part === i ? "on" : ""} aria-pressed={part === i} onClick={() => setPart(i)}>
                {g.label} <ArrowRight size={14} />
              </button>
            ))}
          </div>
          <div className="pages">
            <strong>{NAV[part].label}</strong>
            {NAV[part].items.map((i) => (
              <Link key={i.href} href={i.href} onClick={close}>
                {i.label}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </header>
  );
}
