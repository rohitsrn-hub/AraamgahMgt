# SARAI — Financial audit brief: what changed, and how to audit November 2026

*One page. For the owner. 14 Dec 2026.*

## What changed in the app (Nov–Dec 2026)

| Area | What the app now does | Why it matters for the accounts |
|---|---|---|
| **One calculation** | Every report, bill and check uses the same money engine | The four reports can no longer disagree |
| **Check-out** | Bill comes from the server; payment ≠ bill needs a typed reason; late check-out (2+ nights) needs confirmation; red banner for guests overdue to check out | Stops silent short/excess payments and forgotten check-outs (BK1293) |
| **Org / Non-Org** | Non-Org needs a confirm at booking; at check-in "Org card seen? Yes/No" for every family member, no default | Wrong Non-Org billing was the biggest Sep/Oct error (₹12,100) |
| **Advance** | The amount typed is kept (no reset to ₹400) | BK1170 type errors |
| **Extra beds** | Charged at check-out, each bed-night in the month of that night | Month-end stays split correctly |
| **Early check-out / special rate** | Early check-out billed for nights stayed (no penalty, Dec 2026); admin can set a negotiated rate (bulk bookings), recorded | Real-world discounts are in the books, not done on paper |
| **Payments log** | Audit check compares the cash log (Net Revenue) with each booking | Dashboard and bookings tell the same cash story |
| **Bill numbers** | Issued by the app at check-out, never reused | Replaces the paper bill-number column |
| **Daily cash** | Dashboard → "Today's cash": count and close each evening | Errors found the same day |
| **Close month** | Freezes a checked month; later changes need an admin reason and are listed | A figure given to the accountant never moves |
| **Corrections** | Preview → Apply (backup first, originals kept) → Undo | Safe fixes to past bookings |

## How to audit November 2026 — step by step

1. **Before you start (once):** if not done, apply any pending corrections (Reports → Approved data corrections → Preview → Apply),
   check September = ₹2,29,700 and October = ₹2,42,725 on the Monthly Report, then **Close month** 2026-09 and 2026-10.
   (Otherwise November changes could still move them.)
2. **Clear open items:** Bookings page — no red *overdue* banner and no amber *stale* banner left for November. Every November
   guest must be checked out on the real date.
3. **Run the Audit check** (Reports, admin). In December it covers **November** only. Press it; the result is copied.
4. **Read it in this order:**
   - `reports.consistent` must be **true** (four reports agree). Note `totals.revenue` — that is November's figure.
   - `checked_out_in_month.differ_from_billed` should be **0**; `unexplained` should be **empty**.
   - `under_collected` / `over_collected`: each booking listed is either a real dues/refund or an entry error — check it.
   - `cash_log_differs` should be **empty**.
   - `month_counts`: uninformed early check-outs, Non-Org bookings, cancelled-after-check-in — review each.
   - `bill_numbers`: November check-outs were mostly before app bill numbers started, so *"without a bill number"*
     is expected for November; from December it must be 0 with no gaps or duplicates.
   - `backups`: latest within ~26 h; download one to the computer now (Backup & Restore).
5. **Compare with the register / accountant's sheet** for November: the total, then any booking that differs.
   Known causes to look for first: Org vs Non-Org; extra beds not entered; advance entered wrongly; early-departure penalty;
   special rates; stays crossing 31 Oct/1 Nov or 30 Nov/1 Dec (split by night in the app).
   Send me the sheet photos and the Audit check text if you want me to do this comparison.
6. **Fix** each real error through the app (or an approved correction), then run the Audit check again until clean.
7. **Hand over and close:** download the Monthly Report PDF for November, give it to the accountant, then
   **Reports → Close month → 2026-11**. Record the figure.

**From December onward:** close the cash every evening on the Dashboard, clear the overdue banner daily, and repeat
steps 2–7 in the first week of each month. With these, the register becomes a cross-check you can phase out.
