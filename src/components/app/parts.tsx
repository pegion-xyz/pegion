"use client";

import { useEffect, useState } from "react";
import { explorerTx } from "@/config/brand";
import { SMALL_CROWD } from "@/config/contracts";
import { useWallet } from "@/components/wallet/WalletProvider";
import { useWalletModal } from "@/components/wallet/WalletButton";
import type { TxState } from "@/components/app/useTx";
import { plural } from "@/lib/format";
import type { KeyPublic } from "@/lib/server/state";

export function TxNote({ state, done }: { state: TxState; done?: string }) {
  if (state.step === "idle") return null;
  const text = { wallet: "Confirm in your wallet…", mining: "Sent. Waiting for the chain…", done: done ?? "Done.", error: state.message ?? "That did not work.", idle: "" }[state.step];
  return (
    <p role="status" className={`pg-note ${state.step === "error" ? "bad" : ""}`} data-testid="tx-note" data-step={state.step}>
      {text}
      {state.hash ? (
        <>
          {" "}
          <a className="pg-link" href={explorerTx(state.hash)} target="_blank" rel="noreferrer">View transaction</a>
        </>
      ) : null}
    </p>
  );
}

/** Shows children only with a wallet on the right network; otherwise the one button that gets there. */
export function NeedWallet({ why, children }: { why: string; children: React.ReactNode }) {
  const { address, onChain, switchNetwork, switching } = useWallet();
  const { open } = useWalletModal();
  if (!address) return <div className="grid justify-items-start gap-3"><p>{why}</p><button type="button" className="pg-btn" onClick={open} data-testid="connect-here">Connect wallet</button></div>;
  if (!onChain) return <div className="grid justify-items-start gap-3"><p>Your wallet is on another network.</p><button type="button" className="pg-btn" onClick={switchNetwork} disabled={switching}>Switch to Robinhood Chain</button></div>;
  return <>{children}</>;
}

/** How many people a credit of this key hides among. */
export function Crowd({ k }: { k: Pick<KeyPublic, "sold" | "buyers"> }) {
  return (
    <div className={`pg-note ${k.sold < SMALL_CROWD || k.buyers < SMALL_CROWD ? "warn" : ""}`} data-testid="crowd">
      <b>{plural(k.sold, "credit")} sold to {plural(k.buyers, "wallet")} under this key.</b>{" "}
      {k.sold < SMALL_CROWD || k.buyers < SMALL_CROWD ? "Few buyers, easy to guess. Anyone who sees a credit being used can narrow it down to these wallets." : "That is how many you are hidden among at most. A seller can raise these numbers by buying from itself."}
    </div>
  );
}

/** Current time in seconds, ticking. 0 on the server. */
export function useNow(every = 1000) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const f = () => setNow(Math.floor(Date.now() / 1000));
    const t = setInterval(f, every);
    const first = setTimeout(f, 0);
    return () => {
      clearInterval(t);
      clearTimeout(first);
    };
  }, [every]);
  return now;
}

export const NotDeployed = ({ what }: { what: string }) => (
  <p className="pg-note" data-testid="not-deployed">
    <b>Not open yet.</b> The PegionEscrow contract is written and tested but not deployed, so {what}.
  </p>
);
