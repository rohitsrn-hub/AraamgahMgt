import { useEffect, useState, useCallback } from "react";
import axios from "axios";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { ShieldCheck, CheckCircle, WarningCircle, XCircle, Info, CircleNotch, FilePdf, Copy, ArrowClockwise, Lock } from "@phosphor-icons/react";
import { API } from "@/App";
import { useAuth } from "@/contexts/AuthContext";
import { fmtINR } from "@/utils/formatters";
import { generateAuditPDF } from "@/utils/pdfUtils";

// Month-end audit (owner, Dec 2026). Pressing Audit runs every check on the server; the screen
// then ticks the checks off one by one with their real results, and lists every item to check
// against the register as a card, where staff record what they found. Everyone can view; staff
// and administrators record decisions; an administrator closes the month here when it is clean.
// The checks run together on the server in a few seconds — the ticking only reveals results.

const CHECK_TITLES = [
  "All four reports agree", "Every bill matches the reports", "Money collected matches the bills",
  "Dashboard cash log matches the bookings", "Bill numbers: none repeated or skipped", "No guests left open",
  "Unusual situations", "Refund records", "Daily cash closed every day", "Closed months unchanged", "Backups",
];

const STATUS = {
  ok: { icon: CheckCircle, cls: "text-emerald-600", label: "OK" },
  warn: { icon: WarningCircle, cls: "text-amber-600", label: "Check" },
  fail: { icon: XCircle, cls: "text-red-600", label: "Fail" },
  info: { icon: Info, cls: "text-slate-500", label: "Info" },
};

const ddmm = (d) => { try { return format(parseISO(d), "dd/MM/yyyy"); } catch { return d || "—"; } };
const prevMonth = () => {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

function IssueCard({ item, month, decisions, canReview, onSaved }) {
  const [choice, setChoice] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const r = item.review;
  const f = item.facts || {};
  const save = async () => {
    setBusy(true);
    try {
      await axios.post(`${API}/reports/audit/review`, { month, key: item.key, decision: choice, note });
      toast.success("Recorded");
      setChoice(null); setNote("");
      onSaved();
    } catch (e) {
      const d = e.response?.data?.detail;
      toast.error((d && typeof d === "object" ? d.message : d) || "Could not record the decision");
    } finally { setBusy(false); }
  };
  const done = r && r.decision !== "needs_correction";
  const edge = done ? "border-emerald-300" : item.severity === "fail" ? "border-red-300" : "border-amber-300";
  return (
    <div className={`rounded-xl border-2 ${edge} bg-white p-4`} data-testid={`audit-issue-${item.key}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-semibold text-slate-800">{item.title}</p>
        {done && <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Reviewed</span>}
        {r && r.decision === "needs_correction" && <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-800">Needs correction</span>}
      </div>
      {f.check_in && (
        <p className="text-sm text-slate-500 mt-0.5">
          {ddmm(f.check_in)} → {ddmm(f.check_out)}{f.rooms?.length ? ` · Room ${f.rooms.join(", ")}` : ""} · {f.guest_type}
          {f.bill_number ? ` · Bill ${f.bill_number}` : ""}
        </p>
      )}
      {Object.keys(item.figures || {}).length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {Object.entries(item.figures).map(([k, v]) => (
            <span key={k}><span className="text-slate-500">{k}: </span><b>{typeof v === "number" ? fmtINR(v, 0) : v}</b></span>
          ))}
        </div>
      )}
      {item.cause && <p className="mt-2 text-sm text-slate-700">{item.cause}</p>}
      {r && (
        <p className="mt-2 text-xs text-slate-600 bg-slate-50 rounded p-2">
          <b>{decisions[r.decision] || r.decision}</b>{r.note ? ` — ${r.note}` : ""} <span className="text-slate-400">({r.by}, {ddmm(String(r.at).slice(0, 10))})</span>
        </p>
      )}
      {canReview && (
        <div className="mt-3">
          <div className="flex flex-wrap gap-2">
            {Object.entries(decisions).map(([k, label]) => (
              <button key={k} onClick={() => setChoice(k)}
                className={`text-xs px-3 py-1.5 rounded-lg border font-semibold ${choice === k ? "bg-slate-800 text-white border-slate-800" : "bg-white border-slate-300 text-slate-700"}`}>
                {label}
              </button>
            ))}
          </div>
          {choice && (
            <div className="mt-2 flex flex-col sm:flex-row gap-2">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={choice === "correct" ? "Note (optional)" : "What did the register show? (required)"}
                className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              <button onClick={save} disabled={busy} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold disabled:opacity-60">Save</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Audit() {
  const { user } = useAuth();
  const [month, setMonth] = useState(prevMonth());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [shown, setShown] = useState(0);
  const historical = month !== prevMonth();

  const run = useCallback(async (m, animate = true) => {
    setLoading(true);
    if (animate) { setShown(0); setData(null); }
    try {
      const res = await axios.get(`${API}/reports/audit`, { params: { month: m } });
      setData(res.data);
      if (!animate) setShown(res.data.checks.length);
    } catch (e) {
      const d = e.response?.data?.detail;
      toast.error((d && typeof d === "object" ? d.message : d) || "The audit could not be run");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { run(month); }, [month, run]);
  // Tick the checks off one by one once the results are in.
  useEffect(() => {
    if (!data || shown >= data.checks.length) return undefined;
    const t = setTimeout(() => setShown((n) => n + 1), 350);
    return () => clearTimeout(t);
  }, [data, shown]);

  const finished = data && shown >= data.checks.length;
  const canReview = user?.role === "admin" || user?.role === "staff";
  const toCheck = finished ? data.issues.filter((i) => !i.review || i.review.decision === "needs_correction") : [];
  const reviewed = finished ? data.issues.filter((i) => i.review && i.review.decision !== "needs_correction") : [];

  const copyForClaude = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(data.raw)); toast.success("Copied. Paste it into Claude."); }
    catch { toast.error("Copying failed on this device."); }
  };
  const closeMonth = async () => {
    if (!window.confirm(`Close ${data.label}? Its figures will be frozen. Later changes will need an administrator and a reason.`)) return;
    try {
      const res = await axios.post(`${API}/admin/months/close`, { month: data.month });
      toast.success(`${data.label} closed at ${fmtINR(res.data.revenue, 0)}`);
      run(month, false);
    } catch (e) {
      const d = e.response?.data?.detail;
      toast.error((d && typeof d === "object" ? d.message : d) || "Could not close the month");
    }
  };

  const titles = data ? data.checks.map((c) => c.title) : CHECK_TITLES;
  return (
    <div className="space-y-5 max-w-4xl" data-testid="audit-page">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-800 flex items-center gap-2">
            <ShieldCheck size={32} weight="duotone" className="text-emerald-600" /> Month-end audit
          </h1>
          <p className="text-slate-500 mt-1">
            {data ? data.label : "…"}{historical ? " — historical audit (for investigation; cannot be closed here)" : " — the month just ended"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm text-slate-600" htmlFor="audit-month">Month</label>
          <input id="audit-month" type="month" value={month} max={prevMonth()}
            onChange={(e) => e.target.value && setMonth(e.target.value)} className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm" />
          {historical && <button onClick={() => setMonth(prevMonth())} className="text-sm text-blue-700 underline">Back to last month</button>}
        </div>
      </div>

      {/* Stage 1: the checklist */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <p className="font-semibold text-slate-700 mb-2">Checks carried out</p>
        <ul className="divide-y divide-slate-100">
          {titles.map((t, i) => {
            const c = data && i < shown ? data.checks[i] : null;
            const S = c ? STATUS[c.status] : null;
            return (
              <li key={t} className="py-2 flex items-start gap-3">
                {S ? <S.icon size={22} weight="fill" className={`${S.cls} flex-shrink-0 mt-0.5`} />
                  : <CircleNotch size={22} className="text-slate-300 animate-spin flex-shrink-0 mt-0.5" />}
                <div className="min-w-0">
                  <p className={`font-medium ${c ? "text-slate-800" : "text-slate-400"}`}>{t}</p>
                  {c && <p className="text-sm text-slate-600">{c.summary}{c.detail ? <span className="text-slate-400"> · {c.detail}</span> : null}</p>}
                  {!c && <p className="text-sm text-slate-400">{loading || data ? "Checking…" : "Waiting"}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Stage 2: verdict and the items to check */}
      {finished && (
        <>
          <div className={`rounded-xl p-4 border-2 ${data.verdict.ready ? "border-emerald-300 bg-emerald-50" : data.verdict.failed_checks ? "border-red-300 bg-red-50" : "border-amber-300 bg-amber-50"}`}>
            <p className="text-xl font-bold text-slate-800">{data.label}: {data.verdict.headline}</p>
            <p className="text-slate-700 mt-1">
              Month revenue {fmtINR(data.verdict.revenue, 0)} · {data.verdict.issues} item(s) found · {data.verdict.reviewed} reviewed
              {data.month_is_closed ? " · this month is closed" : ""}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => generateAuditPDF(data)} className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm font-semibold flex items-center gap-1"><FilePdf size={16} /> Download audit (PDF)</button>
              <button onClick={() => run(month)} className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm font-semibold flex items-center gap-1"><ArrowClockwise size={16} /> Run again</button>
              <button onClick={copyForClaude} className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm font-semibold flex items-center gap-1"><Copy size={16} /> Copy for Claude</button>
              {data.can_close && (
                <button onClick={closeMonth} className="px-3 py-2 rounded-lg bg-emerald-700 text-white text-sm font-semibold flex items-center gap-1"><Lock size={16} /> Close {data.label}</button>
              )}
            </div>
            {!data.verdict.ready && !historical && (
              <p className="text-xs text-slate-600 mt-2">The month can be closed once every check is green or amber and every item below has been reviewed.</p>
            )}
          </div>

          {toCheck.length > 0 && (
            <div className="space-y-3">
              <p className="font-semibold text-slate-700">To check against the register ({toCheck.length})</p>
              {toCheck.map((i) => <IssueCard key={i.key} item={i} month={data.month} decisions={data.decisions} canReview={canReview} onSaved={() => run(month, false)} />)}
            </div>
          )}
          {reviewed.length > 0 && (
            <details className="rounded-xl border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer font-semibold text-slate-700">Reviewed ({reviewed.length})</summary>
              <div className="space-y-3 mt-3">
                {reviewed.map((i) => <IssueCard key={i.key} item={i} month={data.month} decisions={data.decisions} canReview={canReview} onSaved={() => run(month, false)} />)}
              </div>
            </details>
          )}
          {data.issues.length === 0 && <p className="text-emerald-700 font-semibold">Nothing to check: every booking in {data.label} matches.</p>}
        </>
      )}
    </div>
  );
}
