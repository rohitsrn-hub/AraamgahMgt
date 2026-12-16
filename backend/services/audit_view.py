"""
The month-end audit in plain language (owner, Dec 2026): turns the raw audit (server._audit_raw)
into a CHECKLIST of the checks carried out, each green / amber / red with a one-line result, and a
list of ISSUES to check against the register, one card per booking, with the app's likely cause
written out. Pure functions: everything they need is passed in, so they are easy to test.
"""
from typing import Dict, List, Optional


def rupees(x) -> str:
    """₹ with Indian digit grouping, no paise for whole amounts."""
    x = round(float(x or 0), 2)
    neg, x = x < 0, abs(x)
    whole, paise = int(x), round((x - int(x)) * 100)
    s = str(whole)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        s = ",".join(parts + [tail])
    return ("-" if neg else "") + "₹" + s + (f".{paise:02d}" if paise else "")


OK, WARN, FAIL, INFO = "ok", "warn", "fail", "info"

DECISIONS = {
    "genuine_due": "Genuine due / refund (left as it is)",
    "correct": "Checked: the app is correct",
    "needs_correction": "Needs correction",
}


def _booking_facts(b: Optional[dict]) -> Dict:
    if not b:
        return {}
    return {
        "check_in": b.get("check_in_date"),
        "check_out": b.get("actual_checkout_date") or b.get("check_out_date"),
        "booked_check_out": b.get("check_out_date"),
        "rooms": b.get("room_numbers") or [],
        "guest_type": "Org" if b.get("is_org") else "Non-Org",
        "staff_reason": b.get("payment_difference_reason"),
        "bill_number": b.get("bill_number"),
    }


def _likely_cause_short(b: Optional[dict]) -> str:
    """Why a guest paid less than the bill, as far as the booking itself shows."""
    if not b:
        return "Guest paid less than the bill."
    reasons = []
    if b.get("charge_reason") == "early_checkout_not_informed":
        reasons.append("The guest left early without having said so at check-in, so the app billed the full booked stay. "
                       "If only the nights stayed were collected, the early-departure charge was in effect waived.")
    non_org_rooms = [m.get("room_number") for m in (b.get("room_guest_mapping") or []) if m.get("charge_category") == "Non-Org"]
    if not b.get("is_org"):
        reasons.append("The booking is Non-Org, billed at the Non-Org rate. If the guest was Org, the bill is too high.")
    elif non_org_rooms:
        reasons.append(f"Room(s) {', '.join(non_org_rooms)} were billed at the Non-Org rate (a family member without an Org card). "
                       "If the register charged Org, the bill is too high.")
    if b.get("payment_difference_reason"):
        reasons.append(f"Staff's reason at check-out: \"{b['payment_difference_reason']}\".")
    if not reasons:
        reasons.append("The guest paid less than the bill. Either it is a genuine amount still due, an advance taken "
                       "but not entered, or a wrong rate.")
    return " ".join(reasons)


def _likely_cause_extra(b: Optional[dict]) -> str:
    out = ["The guest paid more than the bill. Usually an extra bed or a night that was not entered at check-out, "
           "or an advance entered twice; otherwise a refund is owed."]
    if b and b.get("payment_difference_reason"):
        out.append(f"Staff's reason at check-out: \"{b['payment_difference_reason']}\".")
    return " ".join(out)


def build(raw: Dict, *, bookings_by_number: Dict[str, dict], reviews: Dict[str, dict],
          open_bookings: List[dict], daily: Dict, closed: Dict, month_is_closed: bool) -> Dict:
    """raw: server._audit_raw() for the month. Returns {checks, issues, verdict}."""
    rep = raw.get("reports", {})
    tot = rep.get("totals", {})
    rev = (tot.get("revenue") or {}).get("room_allotment")
    days = (tot.get("room_days") or {}).get("room_allotment")
    nbk = (tot.get("bookings") or {}).get("room_allotment")
    co = raw.get("checked_out_in_month", {})
    under, over = raw.get("under_collected", []), raw.get("over_collected", [])
    mc = raw.get("month_counts", {})
    bn = raw.get("bill_numbers", {})
    cs = raw.get("current_state", {})
    bk = cs.get("backups", {})
    checks, issues = [], []

    def check(cid, title, status, summary, detail=""):
        checks.append({"id": cid, "title": title, "status": status, "summary": summary, "detail": detail})

    def issue(key, kind, severity, title, booking=None, figures=None, cause="", check_id=""):
        b = bookings_by_number.get(booking) if booking else None
        issues.append({"key": key, "kind": kind, "severity": severity, "title": title, "booking_number": booking,
                       "facts": _booking_facts(b), "figures": figures or {}, "cause": cause, "check": check_id,
                       "review": reviews.get(key)})

    # 1. Reports agree
    if rep.get("error"):
        check("reports", "All four reports agree", FAIL, "The reports could not be calculated", rep["error"])
        issue("reports:error", "reports", FAIL, "The reports could not be calculated", cause=rep["error"], check_id="reports")
    elif rep.get("consistent"):
        check("reports", "All four reports agree", OK, f"{rupees(rev)} · {days} room-days · {nbk} bookings")
    else:
        mism = "; ".join(f"{m['check']}: {m['left']} vs {m['right']}" for m in rep.get("mismatches", []))
        check("reports", "All four reports agree", FAIL, "The reports disagree", mism)
        issue("reports:disagree", "reports", FAIL, "The four reports do not agree",
              cause="Run the audit again in a minute (bookings may have been edited while it ran). If it persists, "
                    "send the 'Copy for Claude' text: it names the bookings behind the difference.", check_id="reports")

    # 2. Bills match the reports
    n_diff, unexpl = co.get("differ_from_billed", 0), raw.get("unexplained", [])
    if n_diff == 0:
        check("bills", "Every bill matches the reports", OK, f"{co.get('checked_out', 0)} stays checked out in the month")
    else:
        check("bills", "Every bill matches the reports", FAIL if unexpl else WARN,
              f"{n_diff} stored bill(s) differ from the reports by {rupees(co.get('reported_minus_billed'))}")
        for d in raw.get("differing_bookings", [])[:40]:
            issue(f"bill:{d['bk']}", "bill", FAIL if d.get("why") == "unexplained" else WARN,
                  f"{d['bk']}: stored bill differs from the reports", d["bk"],
                  {"Reports count": d["reported"], "Stored bill": d["billed"], "Paid": d["collected"]},
                  "The bill saved at check-out is not what every report now counts for this stay"
                  + ("" if d.get("why") == "unexplained" else f" (known cause: {d['why'].replace('_', ' ').replace('+', ', ')})")
                  + ". Check which is right against the register.", "bills")

    # 3. Collected vs billed
    short, extra = co.get("reported_but_not_collected", 0), co.get("collected_beyond_reported", 0)
    if not under and not over:
        check("collected", "Money collected matches the bills", OK, f"{rupees(co.get('collected'))} collected in full")
    else:
        bits = []
        if under:
            bits.append(f"{rupees(short)} short on {len(under)} booking(s)")
        if over:
            bits.append(f"{rupees(extra)} extra on {len(over)} booking(s)")
        check("collected", "Money collected matches the bills", WARN, "; ".join(bits))
        for u in under:
            b = bookings_by_number.get(u["bk"])
            issue(f"short:{u['bk']}", "short", WARN, f"{u['bk']}: paid {rupees(u['short_by'])} less than the bill", u["bk"],
                  {"Billed": u["billed"], "Advance": u["advance"], "At check-out": u["final_payment"], "Short": u["short_by"]},
                  _likely_cause_short(b), "collected")
        for o in over:
            b = bookings_by_number.get(o["bk"])
            issue(f"extra:{o['bk']}", "extra", WARN, f"{o['bk']}: paid {rupees(o['extra'])} more than the bill", o["bk"],
                  {"Billed": o["billed"], "Advance": o["advance"], "At check-out": o["final_payment"], "Extra": o["extra"]},
                  _likely_cause_extra(b), "collected")

    # 4. Payments log (what Net Revenue counts) vs bookings
    cl = raw.get("cash_log_differs", [])
    if not cl:
        check("cashlog", "Dashboard cash log matches the bookings", OK, "Net Revenue figures are reliable")
    else:
        check("cashlog", "Dashboard cash log matches the bookings", FAIL, f"{len(cl)} booking(s) differ")
        for c in cl:
            issue(f"cashlog:{c['bk']}", "cashlog", FAIL, f"{c['bk']}: dashboard cash log differs from the booking", c["bk"],
                  {"Booking advance": c["booking_advance"], "Log advance": c["log_advance"],
                   "Booking final": c["booking_final"], "Log final": c["log_final"]},
                  "The payment recorded on the booking and the payment in the cash log (used for Net Revenue) disagree. "
                  "Find which is right; an approved correction brings the other into line.", "cashlog")

    # 5. Bill numbers
    dup, gaps, missing = bn.get("duplicates", []), bn.get("missing_from_the_series", []), bn.get("checked_out_in_month_without_a_bill_number", 0)
    if dup or gaps:
        check("billno", "Bill numbers: none repeated or skipped", FAIL,
              f"{len(dup)} repeated, {len(gaps)} missing from the series")
        issue("billno:series", "billno", FAIL, "Bill number series is broken",
              figures={"Repeated": ", ".join(map(str, dup)) or "none", "Missing": ", ".join(map(str, gaps)) or "none"},
              cause="Every bill number must be used once. Find the bookings with these numbers.", check_id="billno")
    else:
        extra_txt = f"; {missing} check-out(s) from before app bill numbers started" if missing else ""
        check("billno", "Bill numbers: none repeated or skipped", OK,
              (f"{bn.get('first')}–{bn.get('last')}, no gaps" if bn.get("issued") else "none issued yet") + extra_txt)

    # 6. Bookings left open
    if not open_bookings:
        check("open", "No guests left open", OK, "No overdue check-outs or stale bookings from this month")
    else:
        check("open", "No guests left open", FAIL, f"{len(open_bookings)} booking(s) still open")
        for o in open_bookings:
            issue(f"open:{o['booking_number']}", "open", FAIL, f"{o['booking_number']}: {o['what']}", o["booking_number"],
                  cause="Until this is checked out (or cancelled) the month's figures can still change. "
                        "Do it from the Bookings page with the real date.", check_id="open")

    # 7. Situations to look at
    risky = []
    if mc.get("uninformed_early_checkouts"):
        risky.append(f"{mc['uninformed_early_checkouts']} early departure(s) billed for the full stay")
    for bkno in mc.get("closed_outside_the_checkout_screen", []):
        issue(f"outside:{bkno}", "outside", WARN, f"{bkno}: closed without the check-out screen", bkno,
              cause="Marked departed from the stale-booking list: no check-out bill was made. Confirm the stay and payment.", check_id="risk")
    for bkno in mc.get("cancelled_after_check_in", []):
        issue(f"cancelled:{bkno}", "cancelled", WARN, f"{bkno}: cancelled after the guest checked in", bkno,
              cause="Checked-in guests should be checked out, not cancelled. Confirm the guest did not stay.", check_id="risk")
    for bkno in mc.get("non_org_bookings_with_an_org_rate_room", []):
        issue(f"orgroom:{bkno}", "orgroom", WARN, f"{bkno}: Non-Org booking with a room at the Org rate", bkno,
              cause="Confirm the Org rate was right for that room.", check_id="risk")
    n_risk = len(mc.get("closed_outside_the_checkout_screen", [])) + len(mc.get("cancelled_after_check_in", [])) \
        + len(mc.get("non_org_bookings_with_an_org_rate_room", []))
    if n_risk:
        risky.append(f"{n_risk} booking(s) to confirm")
    check("risk", "Unusual situations", WARN if risky else OK, "; ".join(risky) or "None",
          f"{mc.get('checked_out_with_extra_bed_charge', 0)} check-out(s) with extra beds")

    # 8. Refund records
    wr = cs.get("active_bookings_with_wrong_refund_due", [])
    check("refunds", "Refund records", WARN if wr else OK, f"{len(wr)} wrong refund-due amount(s)" if wr else "None wrong")
    for w in wr:
        issue(f"refund:{w['bk']}", "refund", WARN, f"{w['bk']}: refund-due amount looks wrong", w["bk"],
              {"Stored refund due": w["stored_refund_due"], "Should be": w["correct"]},
              "The refund due shown on this booking does not match its advance and total.", "refunds")

    # 9. Daily cash closes
    if daily.get("not_applicable"):
        check("daily", "Daily cash closed every day", INFO, "Daily cash close started in December 2026")
    else:
        nc, dif = daily.get("days_not_closed", []), daily.get("days_with_difference", [])
        st = WARN if (nc or dif) else OK
        bits = [f"{len(nc)} day(s) not closed"] if nc else []
        bits += [f"{len(dif)} day(s) closed with a difference"] if dif else []
        check("daily", "Daily cash closed every day", st, "; ".join(bits) or "Every day closed and matched")
        if nc:
            issue("daily:not_closed", "daily", WARN, f"{len(nc)} day(s) without a cash close",
                  figures={"Days": ", ".join(d[8:10] + "/" + d[5:7] for d in nc[:31])},
                  cause="Open Today's cash on the Dashboard for each of these days, check the day's payments against the cash book and UPI statement, and close it.",
                  check_id="daily")
        for d in dif:
            issue(f"daily:{d['date']}", "daily", WARN, f"Cash close {d['date'][8:10]}/{d['date'][5:7]}: counted differently from the app",
                  figures={k: v for k, v in d["differences"].items()}, cause=f"Reason given: \"{d.get('note') or '—'}\".", check_id="daily")

    # 10. Closed months unchanged
    bad = [m for m in closed.get("months", []) if not m.get("explained")]
    if bad:
        check("closed", "Closed months unchanged", FAIL, f"{len(bad)} closed month(s) changed without a recorded reason")
        for m in bad:
            issue(f"closed:{m['month']}", "closed", FAIL, f"Closed month {m['month']} has changed",
                  figures={"Closed at": m["revenue"], "Now": m["current_revenue"], "Unexplained": m["unexplained_difference"]},
                  cause="A closed month's figure moved without a recorded adjustment. Investigate before anything else.", check_id="closed")
    else:
        n = len(closed.get("months", []))
        check("closed", "Closed months unchanged", OK, f"{n} closed month(s), all as closed" if n else "No month closed yet",
              "This month is closed" if month_is_closed else "This month is not closed yet")

    # 11. Backups
    hrs, last_dl = bk.get("hours_since_latest"), (bk.get("last_download_to_a_computer") or {}).get("timestamp")
    stale = hrs is None or hrs > 26
    check("backups", "Backups", WARN if stale or not last_dl else OK,
          ("No recent automatic backup" if stale else f"Latest automatic backup {hrs:.0f} h ago")
          + (f"; last copy to a computer {last_dl[:10]}" if last_dl else "; never downloaded to a computer"),
          "Download a backup to a computer at every month end (Backup & Restore).")

    # Verdict
    fails = [c for c in checks if c["status"] == FAIL]
    open_issues = [i for i in issues if not i.get("review") or i["review"].get("decision") == "needs_correction"]
    reviewed = sum(1 for i in issues if i.get("review") and i["review"].get("decision") != "needs_correction")
    ready = not fails and not open_issues
    if ready:
        headline = "Ready to close" if not month_is_closed else "Closed"
    elif fails:
        headline = f"{len(fails)} check(s) failed"
    else:
        headline = f"{len(open_issues)} item(s) to check before closing"
    verdict = {"ready": ready, "headline": headline, "revenue": rev, "issues": len(issues), "reviewed": reviewed,
               "failed_checks": len(fails)}
    order = {FAIL: 0, WARN: 1, INFO: 2, OK: 3}
    issues.sort(key=lambda i: (bool(i.get("review")) and i["review"].get("decision") != "needs_correction", order[i["severity"]]))
    return {"checks": checks, "issues": issues, "verdict": verdict}
