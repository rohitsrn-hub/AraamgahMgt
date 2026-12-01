import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChartBar, Bed, Users, FileText, FileXls } from "@phosphor-icons/react";
import MonthlySummaryTab from "./reports/MonthlySummaryTab";
import RoomOccupancyTab from "./reports/RoomOccupancyTab";
import RoomAllotmentTab from "./reports/RoomAllotmentTab";
import GuestDetailsTab from "./reports/GuestDetailsTab";
import ManualExcelTab from "./reports/ManualExcelTab";
import axios from "axios";
import { toast } from "sonner";
import { API } from "@/App";
import { useAuth } from "@/contexts/AuthContext";
import { fmtINR, istTodayStr } from "@/utils/formatters";

export default function ReportsPage({ settings }) {
  const [activeTab, setActiveTab] = useState("monthly");

  // Audit check: admin-only, read-only. Runs GET /reports/audit-check and
  // copies the result to the clipboard so it can be pasted (from a phone) into
  // the month-end reconciliation session — see
  // docs/month-end-reconciliation-agent.md.
  const { user } = useAuth();
  const [auditCheckBusy, setAuditCheckBusy] = useState(false);
  const [auditCheckText, setAuditCheckText] = useState("");
  const runAuditCheck = async () => {
    setAuditCheckBusy(true);
    try {
      const res = await axios.get(`${API}/reports/audit-check`);
      const text = JSON.stringify(res.data);
      setAuditCheckText(text);
      try {
        await navigator.clipboard.writeText(text);
        toast.success("Audit check finished — result copied. Paste it into the month-end check.");
      } catch {
        toast.warning("Audit check finished, but copying failed. Long-press the box below, Select All, Copy.");
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || "Audit check failed");
    } finally {
      setAuditCheckBusy(false);
    }
  };

  // Approved data corrections (admin): a few specific stored bills / stale values agreed with the
  // owner after the October 2026 check. Preview changes nothing; Apply takes a full backup first and
  // saves every original value; Undo puts them back. See services/corrections_service.py.
  const [corrBusy, setCorrBusy] = useState(false);
  const [corrText, setCorrText] = useState("");
  // Daily cash: the day's payments by mode, to tick against the cash box and the UPI/bank statement.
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
  const corrCall = async (fn) => {
    setCorrBusy(true);
    try { await fn(); }
    catch (error) {
      const d = error.response?.data?.detail;
      toast.error((d && typeof d === "object" ? d.message : d) || "That did not work. Nothing was changed unless a message above says so.");
    }
    finally { setCorrBusy(false); }
  };
  const showCorr = async (data, message) => {
    const text = JSON.stringify(data, null, 1);
    setCorrText(text);
    try { await navigator.clipboard.writeText(text); toast.success(`${message} Details copied.`); }
    catch { toast.success(message); }
  };
  const previewCorrections = () => corrCall(async () => {
    const res = await axios.get(`${API}/admin/corrections`);
    const ready = res.data.preview.filter((p) => p.status === "ready").length;
    await showCorr(res.data, `${ready} correction(s) ready, nothing changed.`);
  });
  const applyCorrections = () => corrCall(async () => {
    const pre = await axios.get(`${API}/admin/corrections`);
    const ready = pre.data.preview.filter((p) => p.status === "ready");
    if (ready.length === 0) { await showCorr(pre.data, "Nothing to apply."); return; }
    const list = ready.map((p) => `${p.booking_number}: ${p.description || p.label}`).join("\n");
    if (!window.confirm(`Apply ${ready.length} correction(s)?\n\n${list}\n\nThese change live bookings and the October reports. A full backup is taken first and every original value is saved, so this can be undone.`)) return;
    const res = await axios.post(`${API}/admin/corrections/apply`);
    await showCorr(res.data, `${res.data.applied} correction(s) applied. Keep the copied details.`);
  });
  // Month close: freeze a checked month's figures (later changes need an administrator's reason).
  // Bill numbers (issued by the app at check-out)
  const billNumbers = () => corrCall(async () => {
    const st = (await axios.get(`${API}/admin/bill-numbers`)).data;
    if (st.last_issued != null) { await showCorr(st, `Last bill number issued: ${st.last_issued}. Next: ${st.next}.`); return; }
    const start = window.prompt("No bill has been issued by the app yet. First bill number (e.g. the next number in the paper bill book):");
    if (!start) return;
    const res = await axios.post(`${API}/admin/bill-numbers/start`, { start: parseInt(start, 10) });
    await showCorr(res.data, `Bills will start at ${res.data.next}.`);
  });

  const closeMonth = () => corrCall(async () => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
    const def = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const month = window.prompt("Close which month? (YYYY-MM). Run the Audit check first: close only a month you have checked.", def);
    if (!month) return;
    if (!window.confirm(`Close ${month}? Its figures will be frozen. Later changes to it will need an administrator and a reason, and will be listed against it.`)) return;
    const res = await axios.post(`${API}/admin/months/close`, { month: month.trim() });
    await showCorr(res.data, `${res.data.month} closed at ${res.data.revenue}.`);
  });
  const showMonths = () => corrCall(async () => {
    const res = await axios.get(`${API}/admin/months`);
    const bad = res.data.months.filter((m) => !m.explained).length;
    await showCorr(res.data, bad ? `${bad} closed month(s) changed without a recorded reason!` : `${res.data.months.length} closed month(s), all explained.`);
  });
  const reopenMonth = () => corrCall(async () => {
    const month = window.prompt("Reopen which closed month? (YYYY-MM)");
    if (!month) return;
    const reason = window.prompt(`Reason for reopening ${month}:`);
    if (!reason) return;
    const res = await axios.post(`${API}/admin/months/reopen`, { month: month.trim(), reason });
    await showCorr(res.data, `${month} reopened.`);
  });
  const undoCorrections = () => corrCall(async () => {
    const pre = await axios.get(`${API}/admin/corrections`);
    const batch = pre.data.batches.find((b) => b.records.some((r) => !r.reverted_at));
    if (!batch) { await showCorr(pre.data, "Nothing to undo."); return; }
    if (!window.confirm(`Put back the original values from the corrections applied on ${batch.applied_at.slice(0, 10)} (${batch.records.length} record(s))?`)) return;
    const res = await axios.post(`${API}/admin/corrections/undo/${batch.batch_id}`);
    await showCorr(res.data, `${res.data.restored} record(s) restored to their original values.`);
  });

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-slate-800 flex items-center gap-3">
          <ChartBar size={36} weight="duotone" className="text-blue-500" />
          Reports
        </h1>
        <p className="text-slate-500 mt-1">Comprehensive reports and analytics</p>
      </div>

      {/* Daily cash close (staff and administrators) */}
      {user?.role !== "viewer" && (
        <div className="p-3 rounded-xl border border-slate-200 bg-white text-sm" data-testid="daily-cash-box">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-slate-700 mr-2">Daily cash</p>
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
      )}

      {/* Month-end audit check (admin only) */}
      {user?.role === "admin" && (
        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-sm" data-testid="audit-check-box">
          <button
            onClick={runAuditCheck}
            disabled={auditCheckBusy}
            className="px-4 py-2 rounded-lg bg-slate-700 text-white font-semibold disabled:opacity-60"
          >
            {auditCheckBusy ? "Running…" : "Audit check (copies result)"}
          </button>
          <span className="ml-3 text-slate-600">For month-end reconciliation. Read-only — changes nothing.</span>
          {auditCheckText && (
            <textarea readOnly value={auditCheckText} rows={4} onFocus={(e) => e.target.select()}
              className="mt-2 w-full text-xs font-mono p-2 border border-slate-300 rounded" />
          )}

          <div className="mt-4 pt-3 border-t border-slate-200" data-testid="corrections-box">
            <p className="font-semibold text-slate-700">Approved data corrections</p>
            <p className="text-slate-600 mt-1">
              Corrections agreed after the October check and the register comparison. Preview changes nothing. Apply takes a full backup
              first and saves every original value; Undo puts them back. The October register corrections DO change October's
              reports (they make the app match the register), so run the Audit check and the Monthly Report again after Apply.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button onClick={previewCorrections} disabled={corrBusy} className="px-3 py-2 rounded-lg bg-white border border-slate-300 font-semibold disabled:opacity-60">Preview</button>
              <button onClick={applyCorrections} disabled={corrBusy} className="px-3 py-2 rounded-lg bg-slate-700 text-white font-semibold disabled:opacity-60">Apply</button>
              <button onClick={undoCorrections} disabled={corrBusy} className="px-3 py-2 rounded-lg bg-white border border-slate-300 font-semibold disabled:opacity-60">Undo last</button>
            </div>
            <p className="font-semibold text-slate-700 mt-4">Close a month</p>
            <p className="text-slate-600 mt-1">
              After the Audit check is clean and the figures are with the accountant, close the month. Nothing can then change it
              silently: staff are refused, and an administrator must give a reason, which is listed against the month.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button onClick={closeMonth} disabled={corrBusy} className="px-3 py-2 rounded-lg bg-slate-700 text-white font-semibold disabled:opacity-60">Close month</button>
              <button onClick={showMonths} disabled={corrBusy} className="px-3 py-2 rounded-lg bg-white border border-slate-300 font-semibold disabled:opacity-60">Closed months</button>
              <button onClick={reopenMonth} disabled={corrBusy} className="px-3 py-2 rounded-lg bg-white border border-slate-300 font-semibold disabled:opacity-60">Reopen</button>
              <button onClick={billNumbers} disabled={corrBusy} className="px-3 py-2 rounded-lg bg-white border border-slate-300 font-semibold disabled:opacity-60">Bill numbers</button>
            </div>
            {corrText && (
              <textarea readOnly value={corrText} rows={6} onFocus={(e) => e.target.select()}
                className="mt-2 w-full text-xs font-mono p-2 border border-slate-300 rounded" />
            )}
          </div>
        </div>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-5 h-auto bg-gradient-to-r from-blue-50 to-indigo-50 p-1 rounded-xl shadow-sm">
          <TabsTrigger 
            value="monthly"
            className="data-[state=active]:bg-blue-600 data-[state=active]:text-white data-[state=active]:shadow-lg transition-all duration-200 py-3 px-4 rounded-lg font-semibold"
          >
            <ChartBar size={20} className="mr-2" weight="fill" />
            <span className="hidden sm:inline">Monthly Summary</span>
            <span className="sm:hidden">Monthly</span>
          </TabsTrigger>
          
          <TabsTrigger 
            value="occupancy"
            className="data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow-lg transition-all duration-200 py-3 px-4 rounded-lg font-semibold"
          >
            <Bed size={20} className="mr-2" weight="fill" />
            <span className="hidden sm:inline">Room Occupancy</span>
            <span className="sm:hidden">Occupancy</span>
          </TabsTrigger>
          
          <TabsTrigger 
            value="allotment"
            className="data-[state=active]:bg-purple-600 data-[state=active]:text-white data-[state=active]:shadow-lg transition-all duration-200 py-3 px-4 rounded-lg font-semibold"
          >
            <FileText size={20} className="mr-2" weight="fill" />
            <span className="hidden sm:inline">Room Allotment</span>
            <span className="sm:hidden">Allotment</span>
          </TabsTrigger>
          
          <TabsTrigger
            value="guests"
            className="data-[state=active]:bg-teal-600 data-[state=active]:text-white data-[state=active]:shadow-lg transition-all duration-200 py-3 px-4 rounded-lg font-semibold"
          >
            <Users size={20} className="mr-2" weight="fill" />
            <span className="hidden sm:inline">Guest Details</span>
            <span className="sm:hidden">Guests</span>
          </TabsTrigger>

          <TabsTrigger
            value="manual-excel"
            className="data-[state=active]:bg-emerald-600 data-[state=active]:text-white data-[state=active]:shadow-lg transition-all duration-200 py-3 px-4 rounded-lg font-semibold"
          >
            <FileXls size={20} className="mr-2" weight="fill" />
            <span className="hidden sm:inline">Manual Excel</span>
            <span className="sm:hidden">Excel</span>
          </TabsTrigger>
        </TabsList>

        {/* Tab Content - Monthly Summary */}
        <TabsContent value="monthly" className="mt-6 bg-blue-50/30 p-6 rounded-xl">
          <MonthlySummaryTab settings={settings} />
        </TabsContent>

        {/* Tab Content - Room Occupancy */}
        <TabsContent value="occupancy" className="mt-6 bg-indigo-50/30 p-6 rounded-xl">
          <RoomOccupancyTab settings={settings} />
        </TabsContent>

        {/* Tab Content - Room Allotment */}
        <TabsContent value="allotment" className="mt-6 bg-purple-50/30 p-6 rounded-xl">
          <RoomAllotmentTab settings={settings} />
        </TabsContent>

        {/* Tab Content - Guest Details */}
        <TabsContent value="guests" className="mt-6 bg-teal-50/30 p-6 rounded-xl">
          <GuestDetailsTab settings={settings} />
        </TabsContent>

        {/* Tab Content - Manual-Format Excel Export */}
        <TabsContent value="manual-excel" className="mt-6 bg-emerald-50/30 p-6 rounded-xl">
          <ManualExcelTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
