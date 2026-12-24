"use client";

import { useEffect, useState } from "react";

const PAIRS = [
  ["Robinhood Chain", "Chain id 4663"],
  ["USDG", "6 decimals"],
  ["RFC 9474", "Blind RSA"],
  ["RSA-2048", "e = 65537"],
  ["SHA-384", "PSS, salt 48"],
  ["Precompile 0x05", "modexp"],
];

/* Six cells that swap their content one at a time, like a departures board. */
export function HeroFacts() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => document.visibilityState === "visible" && setTurn((n) => n + 1), 2200);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="pg-facts-grid">
      {PAIRS.map((pair, i) => {
        const flips = Math.floor((turn + 5 - i) / 6);
        const now = pair[flips % 2];
        const before = pair[(flips + 1) % 2];
        const fresh = flips > 0 && (turn + 5 - i) % 6 === 0;
        return (
          <div className="pg-fact pg-corner" key={pair[0]}>
            <div>
            <span className={flips > 0 ? "in" : ""} key={flips}>{now}</span>
            {fresh ? <span className="gone" aria-hidden="true" key={`x${flips}`}>{before}</span> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
