import { useState, useEffect } from "react";
import axios from "axios";
import { toast } from "sonner";
import { API } from "@/App";
import { fmtINR, istTodayStr } from "@/utils/formatters";

// Daily cash close: the day's payments by mode, counted against the cash box and the UPI/bank
// statement every evening (Dashboard, below Today's & Upcoming Bookings). Staff and administrators.
export default function DailyCashCard() {
  const [cashDay, setCashDay] = useState(istTodayStr());
  const [cash, setCash] = useState(null);
  const loadCash = async () => {
    try { setCash((await axios.get(`${API}/reports/daily-cash`, { params: { day: cashDay } })).data); }
    catch (e) { toast.error(`Could not load the day's payments (${errText(e)})`); }
  };
  // Say exactly what went wrong, so a failure can be traced (status code + server message).
  const errText = (e) => {
    const d = e.response?.data?.detail;
    const msg = d && typeof d === "object" ? d.message : d;
    return e.response ? `error ${e.response.status}${msg ? `: ${msg}` : ""}` : "no answer from the server — check the connection";
  };
  const closeCashDay = async () => {
    const modes = Array.from(new Set([...Object.keys(cash.by_mode), "cash", "upi"]));
    const counted = {};
    for (const m of modes) {
      const label = m === "not recorded" ? "payments with NO MODE recorded" : m.toUpperCase();
      const v = window.prompt(`Amount actually counted / on the statement for ${label} on ${cashDay} (app says ${fmtINR(cash.by_mode[m] || 0, 0)}):`, String(cash.by_mode[m] || 0));
      if (v === null) return;
      counted[m] = parseFloat(v) || 0;
    }
    const send = async (note) => axios.post(`${API}/reports/daily-cash/close`, { day: cashDay, counted, note });
    try {
      await send("");
      toast.success("Day closed: the count matches the app.");
    } catch (e) {
      const d = e.response?.data?.detail;
      if (d?.code !== "difference_needs_note") { toast.error(`Could not close the day (${errText(e)})`); return; }
      const note = window.prompt(`${d.message}\n\nReason (kept with the day's close):`);
      if (!note || !note.trim()) { toast.error("Not closed: a reason is needed when the count differs."); return; }
      try {
        await send(note.trim());
        toast.warning("Day closed with a difference; the reason is recorded.");
      } catch (e2) {
        toast.error(`Could not close the day (${errText(e2)})`);
        return;
      }
    }
    loadCash();
  };

  // Show today's figures when the Dashboard opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadCash(); }, []);

  return (
      <div className="p-3 rounded-xl border border-slate-200 bg-white text-sm" data-testid="daily-cash-box">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-slate-700 mr-2">Today&apos;s cash (daily close)</p>
          <input type="date" value={cashDay} onChange={(e) => setCashDay(e.target.value)} className="border border-slate-300 rounded px-2 py-1" />
          <button onClick={loadCash} className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-semibold">Show</button>
          <button onClick={closeCashDay} disabled={!cash} className="px-3 py-1.5 rounded-lg bg-slate-700 text-white font-semibold disabled:opacity-60">Close the day</button>
        </div>
        {cash && (
          <div className="mt-2">
            <p className="text-slate-700">
              {Object.entries(cash.by_mode).map(([m, v]) => `${m}: ${fmtINR(v, 0)}`).join(" · ") || "Nothing received"}
              {" "}— total <b>{fmtINR(cash.total, 0)}</b>
            </p>
            <ul className="mt-1 text-xs text-slate-600 max-h-40 overflow-y-auto">
              {cash.lines.map((l, i) => (
                <li key={i}>{l.booking_number} · {l.type} · {l.mode} · {fmtINR(l.amount, 0)}{l.correction ? " (correction)" : ""}</li>
              ))}
            </ul>
            {cash.closes.length > 0 && (
              <p className="text-xs mt-1 text-slate-600">
                Closed by {cash.closes[cash.closes.length - 1].closed_by}
                {Object.keys(cash.closes[cash.closes.length - 1].differences).length
                  ? ` with differences: ${JSON.stringify(cash.closes[cash.closes.length - 1].differences)} — ${cash.closes[cash.closes.length - 1].note}`
                  : " — matched"}
              </p>
            )}
          </div>
        )}
      </div>
  );
}
