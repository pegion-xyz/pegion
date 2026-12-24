"use client";

import { useCallback, useState } from "react";
import { useWallet } from "@/components/wallet/WalletProvider";
import { explain, waitForReceipt, type ReceiptLog } from "@/lib/client";

export type TxState = { step: "idle" | "wallet" | "mining" | "done" | "error"; hash?: string; message?: string };
export const DECLINED = "The request was declined in the wallet.";

/** One transaction at a time: asks the wallet, waits for the receipt, and keeps a plain-word state. */
export function useTx() {
  const { sendTransaction } = useWallet();
  const [state, setState] = useState<TxState>({ step: "idle" });
  const run = useCallback(
    async (to: string | undefined, data: string, onHash?: (hash: string) => void | Promise<void>): Promise<{ logs: ReceiptLog[]; contractAddress: string | null; hash: string } | null> => {
      setState({ step: "wallet" });
      let hash = "";
      try {
        hash = await sendTransaction({ ...(to ? { to } : {}), data });
        setState({ step: "mining", hash });
        await onHash?.(hash);
        const r = await waitForReceipt(hash);
        if (!r.ok) {
          setState({ step: "error", hash, message: "The transaction was mined but reverted. No USDG moved." });
          return null;
        }
        setState({ step: "done", hash });
        return { logs: r.logs, contractAddress: r.contractAddress, hash };
      } catch (e) {
        setState({ step: "error", ...(hash ? { hash } : {}), message: explain(e) });
        return null;
      }
    },
    [sendTransaction],
  );
  return { state, setState, run, busy: state.step === "wallet" || state.step === "mining" };
}
