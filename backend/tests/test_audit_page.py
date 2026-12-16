"""The Audit page: a plain-language checklist of the checks carried out and a card per issue to
check against the register, with recorded review decisions. Everyone may view; staff and
administrators may record decisions; only an administrator can close the month."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from inprocess import api, server  # noqa: F401
from services.audit_view import rupees
from test_audit_endpoints import booking


@pytest.fixture(autouse=True)
def today(monkeypatch):
    monkeypatch.setattr(server, "ist_today_str", lambda: "2026-06-10")


def out(**kw):
    base = dict(status="checked_out", actual_checkout_date="2026-05-12", charged_nights=2, charge_reason="normal",
                total_amount=1000.0, advance_paid=400.0, final_payment=600.0, balance_amount=0.0)
    base.update(kw)
    return booking(**base)


def payments_for(bk_id, number, adv, fin):
    rows = []
    if adv:
        rows.append({"id": f"{bk_id}a", "booking_id": bk_id, "booking_number": number, "amount": adv, "payment_type": "advance",
                     "created_at": "2026-05-01T05:00:00+00:00"})
    if fin:
        rows.append({"id": f"{bk_id}f", "booking_id": bk_id, "booking_number": number, "amount": fin, "payment_type": "final",
                     "created_at": "2026-05-12T05:00:00+00:00"})
    return rows


def checks(data):
    return {c["id"]: c for c in data["checks"]}


def test_a_clean_month_is_all_green_and_ready_to_close(api):
    api.seed("bookings", [out()])
    api.seed("payments", payments_for("b1", "BK0001", 400, 600))
    d = api.client.get("/api/reports/audit").json()
    assert (d["month"], d["label"], d["historical"]) == ("2026-05", "May 2026", False)
    c = checks(d)
    assert c["reports"]["status"] == "ok" and "₹1,000" in c["reports"]["summary"]
    assert c["collected"]["status"] == c["cashlog"]["status"] == c["bills"]["status"] == "ok"
    assert c["daily"]["status"] == "info"                   # daily cash close did not exist then
    assert d["issues"] == [] and d["verdict"]["ready"] is True and d["can_close"] is True


def test_a_short_payment_becomes_a_plain_language_card_and_a_review_clears_it(api):
    api.seed("bookings", [out(final_payment=300.0, balance_amount=300.0, charge_reason="early_checkout_not_informed",
                              payment_difference_reason="paid for nights stayed")])
    api.seed("payments", payments_for("b1", "BK0001", 400, 300))
    d = api.client.get("/api/reports/audit").json()
    assert checks(d)["collected"]["status"] == "warn" and "₹300 short on 1" in checks(d)["collected"]["summary"]
    card = d["issues"][0]
    assert card["key"] == "short:BK0001" and card["figures"]["Short"] == 300
    assert "left early" in card["cause"] and "paid for nights stayed" in card["cause"]
    assert card["facts"]["rooms"] == ["C1-01"] and card["facts"]["check_in"] == "2026-05-10"
    assert d["verdict"]["ready"] is False and d["can_close"] is False

    r = api.client.post("/api/reports/audit/review", json={"month": "2026-05", "key": "short:BK0001", "decision": "genuine_due"})
    assert r.status_code == 400                               # a note is needed
    r = api.client.post("/api/reports/audit/review", json={"month": "2026-05", "key": "short:BK0001", "decision": "genuine_due",
                                                            "note": "Register: penalty waived, paid 700"})
    assert r.status_code == 200
    d = api.client.get("/api/reports/audit").json()
    assert d["issues"][0]["review"]["decision"] == "genuine_due" and d["verdict"]["reviewed"] == 1
    assert d["verdict"]["ready"] is True


def test_needs_correction_keeps_the_month_open(api):
    api.seed("bookings", [out(final_payment=700.0, balance_amount=-100.0)])
    api.seed("payments", payments_for("b1", "BK0001", 400, 700))
    api.client.post("/api/reports/audit/review", json={"month": "2026-05", "key": "extra:BK0001",
                                                       "decision": "needs_correction", "note": "bed not entered"})
    d = api.client.get("/api/reports/audit").json()
    assert d["issues"][0]["key"] == "extra:BK0001" and d["verdict"]["ready"] is False


def test_a_cash_log_difference_fails_the_check(api):
    api.seed("bookings", [out()])
    api.seed("payments", payments_for("b1", "BK0001", 0, 600))     # advance never logged
    d = api.client.get("/api/reports/audit").json()
    assert checks(d)["cashlog"]["status"] == "fail" and d["issues"][0]["key"] == "cashlog:BK0001"


def test_open_bookings_from_the_month_are_listed(api):
    api.seed("bookings", [out(), booking(id="b2", booking_number="BK0002", status="checked_in", room_ids=["r2"],
                                         room_numbers=["C1-02"], check_in_date="2026-05-28", check_out_date="2026-05-30")])
    api.seed("payments", payments_for("b1", "BK0001", 400, 600))
    d = api.client.get("/api/reports/audit").json()
    assert checks(d)["open"]["status"] == "fail"
    assert any(i["key"] == "open:BK0002" and "still checked in" in i["title"] for i in d["issues"])


def test_historical_audit_of_an_earlier_month_cannot_be_closed_from_here(api):
    api.seed("bookings", [out(id="h", booking_number="BK0009", check_in_date="2026-03-10", check_out_date="2026-03-12",
                              actual_checkout_date="2026-03-12")])
    d = api.client.get("/api/reports/audit", params={"month": "2026-03"}).json()
    assert d["historical"] is True and d["label"] == "March 2026" and d["can_close"] is False
    assert api.client.get("/api/reports/audit", params={"month": "2026-06"}).status_code == 400   # not ended
    assert api.client.get("/api/reports/audit", params={"month": "March"}).status_code == 400


def test_everyone_may_view_only_staff_and_admin_record_and_only_admin_may_close(api):
    api.seed("bookings", [out()])
    api.seed("payments", payments_for("b1", "BK0001", 400, 600))
    api.as_role("viewer")
    assert api.client.get("/api/reports/audit").status_code == 200
    assert api.client.post("/api/reports/audit/review", json={"month": "2026-05", "key": "x", "decision": "correct"}).status_code == 403
    api.as_role("staff")
    d = api.client.get("/api/reports/audit").json()
    assert d["verdict"]["ready"] is True and d["can_close"] is False


def test_daily_cash_check_counts_unclosed_days_from_december_2026(api, monkeypatch):
    monkeypatch.setattr(server, "ist_today_str", lambda: "2027-01-05")
    api.seed("daily_closes", [{"date": "2026-12-01", "differences": {}, "closed_at": "x"},
                              {"date": "2026-12-02", "differences": {"cash": -100}, "note": "short", "closed_at": "x"}])
    d = api.client.get("/api/reports/audit").json()
    c = checks(d)["daily"]
    assert d["month"] == "2026-12" and c["status"] == "warn"
    assert "29 day(s) not closed" in c["summary"] and "1 day(s) closed with a difference" in c["summary"]


def test_rupees_formatting():
    assert (rupees(217750), rupees(1000), rupees(-75), rupees(12.5)) == ("₹2,17,750", "₹1,000", "-₹75", "₹12.50")
