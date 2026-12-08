import { useEffect, useState } from "react";
import { FUNNEL_STEPS } from "../game/rules/funnel";
import type { AccountsApi, FunnelDay } from "../net/client";

// Builder-only view of the per-day funnel tallies, opened by adding ?funnel to the game's address.
// Not player text: the column names are the step identifiers of funnel.ts. Counts only, no accounts.

export function funnelAsked(): boolean {
  try {
    return new URLSearchParams(window.location.search).has("funnel");
  } catch {
    return false;
  }
}

function dateOf(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(5, 10);
}

export function FunnelView({ api }: { api: AccountsApi }) {
  const [rows, setRows] = useState<FunnelDay[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(true);
  useEffect(() => {
    api.funnelStats().then(setRows, (e) => setError(String(e)));
  }, [api]);
  if (!open) return null;
  const total = (s: (typeof FUNNEL_STEPS)[number]) => (rows ?? []).reduce((a, r) => a + (r.counts[s] ?? 0), 0);
  const opens = total("open");
  return (
    <div className="funnel-view">
      <button className="funnel-close" onClick={() => setOpen(false)}>×</button>
      {error && <pre>{error}</pre>}
      {!rows && !error && <p>…</p>}
      {rows && (
        <table>
          <thead>
            <tr><th>KST</th>{FUNNEL_STEPS.map((s) => <th key={s}>{s}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day}><td>{dateOf(r.day)}</td>{FUNNEL_STEPS.map((s) => <td key={s}>{r.counts[s] ?? 0}</td>)}</tr>
            ))}
            <tr className="sum"><td>Σ</td>{FUNNEL_STEPS.map((s) => <td key={s}>{total(s)}</td>)}</tr>
            <tr className="sum"><td>%</td>{FUNNEL_STEPS.map((s) => <td key={s}>{opens ? Math.round((total(s) / opens) * 100) : 0}</td>)}</tr>
          </tbody>
        </table>
      )}
    </div>
  );
}
