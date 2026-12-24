"use client";

import { BRAND, TOKEN, explorerToken } from "@/config/brand";
import { CopyButton } from "@/components/site/CopyButton";

/* The token address, copyable. Before launch it says TBA and copies nothing. */
export function CaPill({ testid }: { testid: string }) {
  const live = TOKEN.isLive;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border border-current/30 px-3 py-2" data-testid={testid}>
      <span className="text-[13px] font-bold">{BRAND.symbol} CA</span>
      <span className="pg-hash min-w-0 flex-1 max-sm:basis-full">{live ? BRAND.ca : "TBA, not launched yet"}</span>
      {live ? (
        <>
          <CopyButton text={BRAND.ca} label="Copy token address" />
          <a className="text-[13px] underline underline-offset-2" href={explorerToken(BRAND.ca)} target="_blank" rel="noreferrer">
            Explorer
          </a>
        </>
      ) : null}
    </div>
  );
}
