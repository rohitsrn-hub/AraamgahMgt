"""App-issued bill numbers, the daily cash close, and the explicit 'Org card seen?' answer."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from inprocess import api, server  # noqa: F401
from test_audit_endpoints import booking, checkin, checkout


def two_stays(api):
    api.seed("bookings", [booking(), booking(id="b2", booking_number="BK0002", room_ids=["r2"], room_numbers=["C1-02"])])
    checkin(api, "b1"); checkin(api, "b2")


def test_bill_numbers_continue_the_paper_book_and_never_repeat(api):
    assert api.client.post("/api/admin/bill-numbers/start", json={"start": 21754}).status_code == 200
    two_stays(api)
    assert checkout(api, "b1", actual_checkout_date="2026-05-12")["bill_number"] == 21754
    assert checkout(api, "b2", actual_checkout_date="2026-05-12")["bill_number"] == 21755
    assert api.client.post("/api/admin/bill-numbers/start", json={"start": 1}).status_code == 400   # can't restart
    assert api.client.get("/api/admin/bill-numbers").json() == {"last_issued": 21755, "next": 21756}


def test_a_refused_check_out_uses_no_number(api):
    two_stays(api)
    r = api.client.post("/api/bookings/check-out", json={"booking_id": "b1", "staff_id": "s1",
                                                          "actual_checkout_date": "2026-05-12", "final_payment": 1})
    assert r.status_code == 409                                           # payment differs, not confirmed
    assert checkout(api, "b2", actual_checkout_date="2026-05-12")["bill_number"] == 1


def test_audit_check_reports_the_bill_number_series(api, monkeypatch):
    monkeypatch.setattr(server, "ist_today_str", lambda: "2026-06-03")
    two_stays(api)
    checkout(api, "b1", actual_checkout_date="2026-05-12"); checkout(api, "b2", actual_checkout_date="2026-05-12")
    bn = api.client.get("/api/reports/audit-check").json()["bill_numbers"]
    assert (bn["issued"], bn["first"], bn["last"], bn["duplicates"], bn["missing_from_the_series"]) == (2, 1, 2, [], [])


def test_daily_cash_lists_the_days_money_by_mode_and_a_difference_needs_a_note(api, monkeypatch):
    api.seed("payments", [
        {"id": "p1", "booking_id": "b1", "booking_number": "BK0001", "amount": 400.0, "payment_type": "advance",
         "payment_mode": "upi", "created_at": "2026-05-10T04:00:00+00:00"},          # 09:30 IST on the 10th
        {"id": "p2", "booking_id": "b1", "booking_number": "BK0001", "amount": 600.0, "payment_type": "final",
         "payment_mode": "cash", "created_at": "2026-05-10T19:00:00+00:00"},         # 00:30 IST on the 11th
    ])
    d = api.client.get("/api/reports/daily-cash", params={"day": "2026-05-10"}).json()
    assert d["by_mode"] == {"upi": 400.0} and d["total"] == 400
    r = api.client.post("/api/reports/daily-cash/close", json={"day": "2026-05-10", "counted": {"upi": 300}})
    assert r.status_code == 400 and r.json()["detail"]["differences"] == {"upi": -100}
    r = api.client.post("/api/reports/daily-cash/close", json={"day": "2026-05-10", "counted": {"upi": 300}, "note": "₹100 UPI pending"})
    assert r.status_code == 200 and r.json()["differences"] == {"upi": -100}
    assert api.client.post("/api/reports/daily-cash/close", json={"day": "2026-05-11", "counted": {"cash": 600}}).json()["differences"] == {}


def test_org_check_in_needs_an_answer_for_every_family_members_card(api):
    api.seed("bookings", [booking()])
    mapping = [{"room_number": "C1-01", "room_category": "Cat I", "has_self": True,
                "family_members": [{"name": "Child", "relation": "s/o", "has_org_card": None}]}]
    r = api.client.post("/api/bookings/check-in", json={"booking_id": "b1", "staff_id": "s1", "room_guest_mapping": mapping})
    assert r.status_code == 400 and "Org card seen" in r.json()["detail"]
    mapping[0]["family_members"][0]["has_org_card"] = True
    assert api.client.post("/api/bookings/check-in", json={"booking_id": "b1", "staff_id": "s1", "room_guest_mapping": mapping}).status_code == 200


def test_daily_cash_copes_with_old_or_untidy_payment_records(api):
    api.seed("payments", [
        {"id": "a", "booking_number": "BK1", "amount": "600", "payment_type": "final", "payment_mode": None,
         "created_at": "2026-12-02T05:00:00+00:00"},
        {"id": "b", "booking_number": "BK2", "amount": 400, "payment_type": "advance", "payment_mode": "Cash",
         "created_at": "2026-12-02T06:00:00+00:00"},
    ])
    api.seed("bookings", [{"id": "x", "final_payment": -50, "actual_check_out": "2026-12-02T06:00:00+00:00"}])
    r = api.client.get("/api/reports/daily-cash", params={"day": "2026-12-02"})
    assert r.status_code == 200
    assert r.json()["by_mode"] == {"not recorded": 550.0, "cash": 400.0}
    r = api.client.post("/api/reports/daily-cash/close", json={"day": "2026-12-02", "counted": {"cash": 400, "not recorded": 550}})
    assert r.status_code == 200 and r.json()["differences"] == {}


def test_guest_history_shows_refunds_paid_pending_and_handed_back(api):
    api.seed("bookings", [booking(status="cancelled", guest_name="Refund Guest"),
                          booking(id="b2", booking_number="BK0002", status="checked_out", guest_name="Refund Guest",
                                  final_payment=-100.0, actual_checkout_date="2026-05-12"),
                          booking(id="b3", booking_number="BK0003", status="cancelled", guest_name="Refund Guest")])
    api.seed("refunds", [{"id": "f1", "booking_id": "b1", "booking_number": "BK0001", "guest_name": "Refund Guest", "amount": 400.0,
                          "status": "completed", "refund_date": "2026-05-03", "transaction_ref": "UPI123", "created_at": "2026-05-01"},
                         {"id": "f2", "booking_id": "b3", "booking_number": "BK0003", "guest_name": "Refund Guest", "amount": 200.0,
                          "status": "pending", "created_at": "2026-05-02"}])
    d = api.client.get("/api/guest-history", params={"guest_name": "Refund Guest"}).json()
    st = d["statistics"]
    assert (st["total_refunded"], st["refunds_pending"]) == (500.0, 200.0)    # 400 paid + 100 handed back; 200 pending
    by = {b["booking_number"]: b for b in d["bookings"]}
    assert by["BK0001"]["refunds"][0]["reference"] == "UPI123" and by["BK0001"]["refunds"][0]["paid_on"] == "2026-05-03"
    assert by["BK0002"]["handed_back"] == 100 and by["BK0003"]["refunds"][0]["status"] == "pending"
