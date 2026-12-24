"use client";

import { useState } from "react";

/** Opens a service by its number. Lists show only the newest ones, and anyone can fill a list with new registrations. */
export function FindService({ onFind, label = "Open" }: { onFind: (id: number) => void; label?: string }) {
  const [text, setText] = useState("");
  const good = /^[1-9]\d{0,8}$/.test(text.trim());
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (good) onFind(Number(text.trim())); }} data-testid="find-service">
      <label className="pg-field">Service number<input inputMode="numeric" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button type="submit" className="pg-btn-line" disabled={!good}>{label}</button>
    </form>
  );
}
