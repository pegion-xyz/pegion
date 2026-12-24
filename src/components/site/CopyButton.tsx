"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "@/components/site/Icons";

export function CopyButton({ text, label, words = false }: { text: string; label: string; words?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={words ? "pg-btn-line mini" : "pg-iconbtn"}
      aria-label={label}
      onClick={() =>
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }, () => undefined)
      }
    >
      {done ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
      {words ? (done ? "Copied" : label) : null}
    </button>
  );
}
